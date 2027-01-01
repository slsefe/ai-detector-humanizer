// POST /api/rewrite — the paid cloud rewrite. The site's own session kit
// resolves the identity; entitlements reserve one generation atomically before
// the provider call, and the reservation is released when the provider fails,
// so concurrent requests never over-deduct. Never blocks on a heuristic.
const TONES = ["plain", "friendly", "formal", "concise"];
const MAX_INPUT_CHARS = 50000;
const SUBSCRIPTION_QUOTA = 320;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function json(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...(headers || {}) },
  });
}

function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

export async function ensureEntitlement(db, userId) {
  const now = new Date().toISOString();
  await db
    .prepare(
      "INSERT OR IGNORE INTO entitlements (user_id, tier, subscription_generations_remaining, subscription_reset_at, credits, updated_at) VALUES (?, 'free', 0, NULL, 0, ?)"
    )
    .bind(userId, now)
    .run();
  const row = await db
    .prepare("SELECT tier, subscription_reset_at FROM entitlements WHERE user_id = ?")
    .bind(userId)
    .first();
  if (!row) return;
  if (String(row.tier || "").startsWith("pro") && typeof row.subscription_reset_at === "string" && Date.parse(row.subscription_reset_at) <= Date.now()) {
    await db
      .prepare("UPDATE entitlements SET subscription_generations_remaining = ?, subscription_reset_at = ?, updated_at = ? WHERE user_id = ?")
      .bind(SUBSCRIPTION_QUOTA, new Date(Date.now() + THIRTY_DAYS_MS).toISOString(), now, userId)
      .run();
  }
}

async function reserveOne(db, userId) {
  const now = new Date().toISOString();
  const subscription = await db
    .prepare(
      "UPDATE entitlements SET subscription_generations_remaining = subscription_generations_remaining - 1, updated_at = ? WHERE user_id = ? AND subscription_generations_remaining > 0 RETURNING subscription_generations_remaining"
    )
    .bind(now, userId)
    .first();
  if (subscription && Number(subscription.subscription_generations_remaining) >= 0) return { kind: "subscription" };
  const credits = await db
    .prepare("UPDATE entitlements SET credits = credits - 1, updated_at = ? WHERE user_id = ? AND credits > 0 RETURNING credits")
    .bind(now, userId)
    .first();
  if (credits && Number(credits.credits) >= 0) return { kind: "credits" };
  return null;
}

async function releaseReservation(db, userId, kind, ledgerId) {
  const now = new Date().toISOString();
  if (kind === "subscription") {
    await db
      .prepare("UPDATE entitlements SET subscription_generations_remaining = subscription_generations_remaining + 1, updated_at = ? WHERE user_id = ?")
      .bind(now, userId)
      .run();
  } else {
    await db.prepare("UPDATE entitlements SET credits = credits + 1, updated_at = ? WHERE user_id = ?").bind(now, userId).run();
  }
  await db.prepare("UPDATE usage_ledger SET released_at = ? WHERE id = ?").bind(now, ledgerId).run();
}

async function remainingFor(db, userId) {
  const row = await db
    .prepare("SELECT subscription_generations_remaining, credits FROM entitlements WHERE user_id = ?")
    .bind(userId)
    .first();
  if (!row) return 0;
  return Number(row.subscription_generations_remaining || 0) + Number(row.credits || 0);
}

function toneInstruction(tone) {
  if (tone === "friendly") return "Keep the phrasing warm and conversational, the way a helpful colleague would write it.";
  if (tone === "formal") return "Use a professional, formal register with complete sentences.";
  if (tone === "concise") return "Make it noticeably shorter: trim filler words and merge overlapping sentences without losing any fact.";
  return "Keep the phrasing plain and direct, in the same register as the original.";
}

function systemPrompt(tone) {
  return [
    "You rewrite text so that it reads as naturally, individually human-written.",
    "Preserve every fact exactly: all amounts, currencies, numbers, dates, names, products and quoted phrases must survive unchanged.",
    "Do not add facts, do not answer the text, and do not add any preamble or commentary.",
    toneInstruction(tone),
    "Answer with the rewritten text only.",
  ].join(" ");
}

async function callGemini(env, text, tone) {
  const base = String(env.GEMINI_BASE || "https://generativelanguage.googleapis.com/v1beta/openai").replace(/\/+$/, "");
  const model = String(env.GEMINI_MODEL || "gemini-2.5-flash");
  const response = await fetch(base + "/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + String(env.GEMINI_API_KEY).trim() },
    body: JSON.stringify({
      model,
      temperature: 0.4,
      messages: [
        { role: "system", content: systemPrompt(tone) },
        { role: "user", content: text },
      ],
    }),
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error("gemini_http_" + response.status);
  const data = await response.json().catch(() => null);
  const rewritten = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (typeof rewritten !== "string" || !rewritten.trim()) throw new Error("gemini_empty_answer");
  return rewritten.trim();
}

export async function handleRewrite(request, env, ctx) {
  if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  if (!sameOrigin(request)) return json({ ok: false, error: "cross_origin_rejected" }, 403);
  const user = await resolveUser(request, env);
  if (!user) return json({ ok: false, error: "auth_required" }, 401);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }
  if (!body || typeof body.text !== "string" || body.text.trim().length < 2) {
    return json({ ok: false, error: "draft_required" }, 400);
  }
  const tone = TONES.includes(body.tone) ? body.tone : "plain";
  const text = body.text.length > MAX_INPUT_CHARS ? body.text.slice(0, MAX_INPUT_CHARS) : body.text;

  if (!env.DB) return json({ ok: false, error: "storage_unavailable" }, 503);
  if (!String(env.GEMINI_API_KEY || "").trim()) return json({ ok: false, error: "gemini_not_connected" }, 503);

  await ensureEntitlement(env.DB, user.id);
  const reservation = await reserveOne(env.DB, user.id);
  if (!reservation) return json({ ok: false, error: "allowance_exhausted" }, 429);

  const ledgerId = "use_" + crypto.randomUUID().replace(/-/g, "").slice(0, 20);
  try {
    await env.DB
      .prepare("INSERT INTO usage_ledger (id, user_id, units, kind, reserved_at) VALUES (?, ?, 1, ?, ?)")
      .bind(ledgerId, user.id, reservation.kind, new Date().toISOString())
      .run();
  } catch {
    await releaseReservation(env.DB, user.id, reservation.kind, ledgerId);
    return json({ ok: false, error: "storage_unavailable" }, 503);
  }

  let rewritten;
  try {
    rewritten = await callGemini(env, text, tone);
  } catch {
    await releaseReservation(env.DB, user.id, reservation.kind, ledgerId);
    return json({ ok: false, error: "rewrite_failed" }, 502);
  }

  try {
    await env.DB.prepare("UPDATE usage_ledger SET settled_at = ? WHERE id = ?").bind(new Date().toISOString(), ledgerId).run();
  } catch {
    /* the rewrite stands; ledger settle is best-effort */
  }
  const remaining = await remainingFor(env.DB, user.id).catch(() => 0);
  return json({ ok: true, rewritten, tone, remaining }, 200);
}
