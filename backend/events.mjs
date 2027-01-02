// POST /api/_site/events: stores the site's own measurement events
// (task_start, task_complete, export, page_view) in D1. One row per event:
// id "evt_" + 16 hex, name, path, props, occurred_at, sid (owner-accounts.md,
// "Events"). Server-only names are rejected here; client-only names are
// accepted either way.
const MAX_EVENTS = 100;
const MAX_PROPS = 2048;
// Names the Worker's own code writes straight into shipsite_events after a
// verified purchase or refund (owner-accounts.md "Events"). A page posting
// them gets HTTP 400 and never a stored row; history is never retagged.
const SERVER_ONLY_EVENT_NAMES = new Set([
  "checkout_started",
  "checkout_completed",
  "checkout_error",
  "checkout_expired",
  "purchase",
  "refund",
  "payment_failed",
  "paid_task",
]);

function eventId() {
  const hex = crypto.randomUUID().replace(/-/g, "");
  return `evt_${hex.slice(0, 16)}`;
}

/** @param {Request} request @param {{ DB?: unknown }} env */
export async function handleEvents(request, env) {
  if (!env.DB) return json({ ok: false, error: "db_missing" }, 503);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: "bad_json" }, 400);
  }
  const events = Array.isArray(body?.events) ? body.events : [body];
  if (!events.length || events.length > MAX_EVENTS) return json({ ok: false, error: "bad_events" }, 400);

  const rows = [];
  for (const event of events) {
    const name = typeof event?.name === "string" ? event.name.slice(0, 64) : "";
    const path = typeof event?.path === "string" ? event.path.slice(0, 512) : "";
    if (!name || !path) continue;
    // Server-only names (owner-accounts.md "Events") are written by the
    // Worker's own code straight into shipsite_events; a page posting them
    // gets HTTP 400, never a stored row.
    if (SERVER_ONLY_EVENT_NAMES.has(name)) return json({ ok: false, error: "server_only_event_name" }, 400);
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(name)) continue;
    let props = null;
    if (event?.props != null) {
      try {
        props = JSON.stringify(event.props);
        if (props.length > MAX_PROPS) props = props.slice(0, MAX_PROPS);
      } catch {
        props = null;
      }
    }
    const occurredAt = typeof event?.occurred_at === "string" && event.occurred_at ? event.occurred_at : new Date().toISOString();
    // The page's sid as it sent it: the visit's id in session mode, empty in
    // aggregate mode. An empty sid is a valid stored row.
    const sid = typeof event?.sid === "string" ? event.sid.slice(0, 64) : "";
    rows.push([eventId(), name, path, props, occurredAt, sid]);
  }
  if (!rows.length) return json({ ok: false, error: "no_valid_events" }, 400);

  const statements = rows.map(
    (row) => env.DB.prepare("INSERT INTO shipsite_events(id,name,path,props,occurred_at,sid) VALUES (?,?,?,?,?,?)").bind(...row),
  );
  try {
    await env.DB.batch(statements);
  } catch (error) {
    console.warn(`events-insert-failed: ${error?.message ?? error}`);
    return json({ ok: false, error: "insert_failed" }, 500);
  }
  return json({ ok: true, received: rows.length });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
