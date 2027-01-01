// Resolves the signed-in identity from the Shipsite sign-in kit's own session
// table (the kit writes sessions there when the broker is bound), and mirrors
// the visitor into the site's users table keyed by Google subject. Returns
// null for signed-out visitors; every metered and checkout route depends on it.
import { unifiedBrokerConfig } from "../lib/shipsite-auth.mjs";

const SESSION_COOKIE = "shipsite_session";

export async function sha256Hex(value) {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function readSessionToken(request) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const at = part.indexOf("=");
    if (at < 0) continue;
    const name = part.slice(0, at).trim();
    if (name === SESSION_COOKIE) return part.slice(at + 1).trim();
  }
  return "";
}

export async function resolveUser(request, env) {
  if (!env || !env.DB) return null;
  const token = readSessionToken(request);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const table = unifiedBrokerConfig(env) ? "shipsite_bridge_sessions" : "shipsite_sessions";
  let row;
  try {
    row = await env.DB
      .prepare(`SELECT id, user_sub, user_email, expires_at FROM ${table} WHERE token_hash = ? LIMIT 1`)
      .bind(tokenHash)
      .first();
  } catch {
    return null;
  }
  if (!row || !row.user_sub) return null;
  const expires = Date.parse(String(row.expires_at || ""));
  if (!Number.isFinite(expires) || expires <= Date.now()) return null;
  const sub = String(row.user_sub);
  const email = String(row.user_email || "");
  const known = await env.DB.prepare("SELECT id FROM users WHERE google_sub = ? LIMIT 1").bind(sub).first().catch(() => null);
  if (known && known.id) return { id: String(known.id), sub, email };
  const id = "user_" + crypto.randomUUID().replace(/-/g, "").slice(0, 20);
  try {
    await env.DB
      .prepare("INSERT OR IGNORE INTO users (id, google_sub, email, created_at) VALUES (?, ?, ?, ?)")
      .bind(id, sub, email, new Date().toISOString())
      .run();
  } catch {
    return null;
  }
  const created = await env.DB.prepare("SELECT id FROM users WHERE google_sub = ? LIMIT 1").bind(sub).first().catch(() => null);
  return { id: String((created && created.id) || id), sub, email };
}
