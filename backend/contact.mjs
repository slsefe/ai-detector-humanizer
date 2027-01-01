const MAX_BODY = 24_000;
const WINDOW_MS = 600_000;
const paths = new Set(['/contact/', '/refund/']);

export function json(body, status = 200, extra = {}) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...extra } });
}

async function readBody(request) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let value = '';
  try {
    for (;;) {
      const { value: chunk, done } = await reader.read();
      if (done) return JSON.parse(value + decoder.decode());
      bytes += chunk.byteLength;
      if (bytes > MAX_BODY) {
        await reader.cancel();
        return null;
      }
      value += decoder.decode(chunk, { stream: true });
    }
  } catch { return null; }
  finally { reader.releaseLock(); }
}

const trimmed = (value) => typeof value === 'string' ? value.trim() : '';
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export async function contact(request, env, ctx) {
  if (request.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405, { Allow: 'POST' });
  const url = new URL(request.url);
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return json({ ok: false, error: 'invalid_origin' }, 403);
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) return json({ ok: false, error: 'invalid_request' }, 415);
  const body = await readBody(request);
  if (!body || Array.isArray(body) || typeof body !== 'object') return json({ ok: false, error: 'invalid_request' }, 400);
  const name = trimmed(body.name);
  const email = trimmed(body.email);
  const message = trimmed(body.message);
  const orderReference = trimmed(body.orderReference);
  const path = paths.has(body.path) ? body.path : '/contact/';
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !message || message.length > 4000 || name.length > 120 || orderReference.length > 160) return json({ ok: false, error: 'invalid_fields' }, 400);
  if (!env.DB) return json({ ok: false, error: 'unavailable' }, 503);
  const now = Date.now();
  const bucket = Math.floor(now / WINDOW_MS);
  const qa = env.SHIPSITE_ENVIRONMENT === 'preview' ? request.headers.get('x-shipsite-qa-visit') : null;
  const key = qa ? `qa:${qa.slice(0, 160)}` : `ip:${request.headers.get('cf-connecting-ip') ?? 'local'}`;
  const visitor = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${bucket}:${key}`))));
  try {
    const slot = await env.DB.prepare(`INSERT INTO contact_rate_limits(visitor, bucket, attempts) VALUES (?, ?, 1)
      ON CONFLICT(visitor, bucket) DO UPDATE SET attempts = attempts + 1 WHERE attempts < 5 RETURNING attempts`)
      .bind(visitor, bucket).first();
    if (!slot) return json({ ok: false, error: 'rate_limited' }, 429, { 'Retry-After': String(Math.ceil(((bucket + 1) * WINDOW_MS - now) / 1000)) });
    if (slot.attempts === 1) ctx.waitUntil(env.DB.prepare('DELETE FROM contact_rate_limits WHERE bucket < ?').bind(bucket - 1).run().catch(() => {}));
    const id = `msg_${hex(crypto.getRandomValues(new Uint8Array(8)))}`;
    const payload = { name, email, message, ...(orderReference ? { orderReference } : {}) };
    await env.DB.prepare('INSERT INTO shipsite_contact_messages(id, path, payload, created_at) VALUES (?, ?, ?, ?)')
      .bind(id, path, JSON.stringify(payload), new Date(now).toISOString()).run();
    return json({ ok: true, received: true, id });
  } catch { return json({ ok: false, error: 'unavailable' }, 503); }
}
