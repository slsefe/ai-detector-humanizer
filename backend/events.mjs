// POST /api/_site/events — the measurement record route the client kit
// (lib/shipsite-events.ts, mounted via SiteChrome) posts page_view, task_start,
// task_complete and export to, and recordServerEvent for the server-side
// measurement (checkout_started, checkout_completed, purchase, refund,
// trial_task). Per .shipsite/plan/owner-accounts.md "Events": the route answers
// 2xx or 4xx for a body it refuses, never 404; server-only names are refused
// from pages; rows land in shipsite_events and are never rewritten.
const MAX_BODY = 24_000;
const MAX_BATCH = 25;
const MAX_PROPS = 4_000;
const NAME_RE = /^[a-z][a-z0-9_]{1,39}$/;
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 120;

// Written by the payment path on the server with evs_ ids; a page must never
// be able to forge them through the public route.
const SERVER_ONLY_NAMES = new Set([
  "checkout_started",
  "checkout_completed",
  "checkout_expired",
  "payment_failed",
  "purchase",
  "refund",
  "paid_task",
  "trial_task",
]);

function json(body, status = 200, extra = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...extra } });
}

function randomEventId(prefix) {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}${hex}`;
}

const encoder = new TextEncoder();

async function digestId(name, key) {
  const data = encoder.encode(`${name}:${key}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  const hex = Array.from(digest.slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
  return `evs_${hex}`;
}

/**
 * Records one server-side measurement event with an evs_ + 16 lowercase hex id.
 * Never retags history: rows already in shipsite_events keep their ids.
 * @param {D1Database} db bound as DB (the site's own D1 database)
 * @param {{name: string, path?: string, props?: object, dedupeKey?: string|null}} spec
 */
export async function recordServerEvent(db, { name, path = "/", props = {}, dedupeKey = null }) {
  if (!db) return false;
  if (!SERVER_ONLY_NAMES.has(name) && !NAME_RE.test(name)) return false;
  const id = dedupeKey ? await digestId(name, dedupeKey) : randomEventId("evs_");
  try {
    await db
      .prepare("INSERT INTO shipsite_events(id,name,path,props,occurred_at,sid) VALUES (?,?,?,?,?,'') ON CONFLICT(id) DO NOTHING")
      .bind(id, name, String(path || "/"), JSON.stringify(props || {}), new Date().toISOString())
      .run();
    return true;
  } catch {
    return false;
  }
}

function readBody(request) {
  return request.text().then((text) => {
    if (!text || text.length > MAX_BODY) return null;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }, () => null);
}

const trimmed = (value) => (typeof value === "string" ? value.trim() : "");
const plainObject = (value) => Boolean(value && typeof value === "object" && !Array.isArray(value));

function validEvent(raw) {
  if (!plainObject(raw)) return null;
  const name = trimmed(raw.name);
  const path = trimmed(raw.path);
  const sid = trimmed(raw.sid);
  if (!NAME_RE.test(name) || SERVER_ONLY_NAMES.has(name)) return null;
  if (!path || path.length > 256 || !path.startsWith("/")) return null;
  if (sid.length > 64) return null;
  if (!plainObject(raw.props) && raw.props !== undefined) return null;
  let props = raw.props || {};
  try {
    // A props object that does not survive a JSON round trip is refused.
    props = JSON.parse(JSON.stringify(props));
  } catch {
    return null;
  }
  if (JSON.stringify(props).length > MAX_PROPS) return null;
  return { name, path, sid, props };
}

// In-memory minute buckets, keyed by the QA visit header when present, else the
// visitor's session id, else the client IP (single isolate per colo).
const buckets = new Map();
function rateLimited(key, now) {
  const minute = Math.floor(now / WINDOW_MS);
  for (const [k, v] of buckets) if (v.minute < minute) buckets.delete(k);
  const entry = buckets.get(key) && buckets.get(key).minute === minute ? buckets.get(key) : { minute, count: 0 };
  entry.count += 1;
  buckets.set(key, entry);
  return entry.count > MAX_PER_WINDOW;
}

export async function handleEvents(request, env, ctx) {
  if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405, { Allow: "POST" });
  if (!env.DB) return json({ ok: false, error: "storage_unavailable" }, 503);
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  if (origin && origin !== url.origin) return json({ ok: false, error: "invalid_origin" }, 403);
  const contentType = request.headers.get("content-type") ?? "";
  // The kit posts JSON; sendBeacon may send the same payload as text/plain.
  if (contentType && !/^(application\/json|text\/plain)(?:\s*;|$)/i.test(contentType)) {
    return json({ ok: false, error: "invalid_request" }, 415);
  }
  const body = await readBody(request);
  if (!body || typeof body !== "object") return json({ ok: false, error: "invalid_request" }, 400);
  const rawEvents = Array.isArray(body.events) ? body.events : [body];
  if (!rawEvents.length || rawEvents.length > MAX_BATCH) return json({ ok: false, error: "invalid_request" }, 400);
  const probeHeader = request.headers.get("x-shipsite-probe") || request.headers.get("x-shipsite-qa-visit") || "";
  const events = [];
  for (const raw of rawEvents) {
    const event = validEvent(raw);
    if (!event) return json({ ok: false, error: "invalid_event" }, 400);
    // Automated browsers and QA visits are marked probe: 1 even on production.
    if (probeHeader || event.props.probe) event.props = { ...event.props, probe: 1 };
    events.push(event);
  }
  const now = Date.now();
  const key = probeHeader
    ? `qa:${probeHeader.slice(0, 160)}`
    : events[0].sid
      ? `sid:${events[0].sid.slice(0, 64)}`
      : `ip:${request.headers.get("cf-connecting-ip") ?? "local"}`;
  if (rateLimited(key, now)) return json({ ok: false, error: "rate_limited" }, 429);
  const occurredAt = new Date(now).toISOString();
  try {
    const statements = events.map((event) =>
      env.DB
        .prepare("INSERT INTO shipsite_events(id,name,path,props,occurred_at,sid) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING")
        .bind(randomEventId("evt_"), event.name, event.path, JSON.stringify(event.props), occurredAt, event.sid)
    );
    await env.DB.batch(statements);
    return json({ ok: true, received: events.length });
  } catch {
    return json({ ok: false, error: "storage_unavailable" }, 503);
  }
}
