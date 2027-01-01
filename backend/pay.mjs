// Waffo payments: plan state, hosted checkout, return lookup, the signed
// webhook that grants entitlements idempotently, and the customer portal.
// The Worker picks test or live credentials from its own environment, never
// by probing which keys happen to be present.
import { WaffoPancake } from "@waffo/pancake-ts";
import { resolveUser, sha256Hex } from "./identity.mjs";
import { ensureEntitlement } from "./rewrite.mjs";
import { recordServerEvent } from "./events.mjs";

const TIERS = {
  "pro": { amountUsd: "5.00", period: "monthly", kind: "subscription", productVar: "WAFFO_PRODUCT_PRO", monthlyQuota: 320 },
  "pro-annual": { amountUsd: "50.00", period: "yearly", kind: "subscription", productVar: "WAFFO_PRODUCT_PRO_ANNUAL", monthlyQuota: 320 },
  pack: { amountUsd: "2.99", period: "onetime", kind: "credits", productVar: "WAFFO_PRODUCT_PACK", creditAmount: 80 },
};
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function json(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...(headers || {}) },
  });
}

function isProduction(env) {
  return env.SHIPSITE_ENVIRONMENT === "production";
}

function waffoCredentials(env) {
  return isProduction(env)
    ? { merchantId: env.PAYMENT_MERCHANT_ID, privateKey: env.PAYMENT_PRIVATE_KEY }
    : { merchantId: env.PAYMENT_TEST_MERCHANT_ID, privateKey: env.PAYMENT_TEST_PRIVATE_KEY };
}

export function waffoClient(env) {
  const credentials = waffoCredentials(env);
  return new WaffoPancake({ merchantId: credentials.merchantId, privateKey: credentials.privateKey });
}

function waffoReady(env, tier) {
  const credentials = waffoCredentials(env);
  const store = env.WAFFO_STORE_ID;
  const product = tier ? env[TIERS[tier].productVar] : null;
  return Boolean(credentials.merchantId && credentials.privateKey && store && product);
}

function paymentMode(env) {
  const credentials = waffoCredentials(env);
  return isProduction(env) && credentials.merchantId && credentials.privateKey ? "live" : "test";
}

export async function handlePayStatus(request, env) {
  const credentials = waffoCredentials(env);
  const products = Object.keys(TIERS)
    .map((tier) => ({ tier, id: env[TIERS[tier].productVar] || null }))
    .filter((entry) => entry.id);
  return json({
    keysBound: Boolean(credentials.merchantId && credentials.privateKey),
    mode: paymentMode(env),
    project: env.SHIPSITE_PROJECT_ID || null,
    products: products.map((entry) => entry.id),
  });
}

export async function handlePayPlan(request, env) {
  const user = await resolveUser(request, env);
  if (!user || !env.DB) return json({ tier: "free", cloud_generations_per_month: 0, credits: 0 });
  await ensureEntitlement(env.DB, user.id);
  const row = await env.DB.prepare("SELECT tier, subscription_generations_remaining, credits FROM entitlements WHERE user_id = ?").bind(user.id).first();
  if (!row) return json({ tier: "free", cloud_generations_per_month: 0, credits: 0 });
  const tier = String(row.tier || "free");
  if (tier === "free") return json({ tier: "free", cloud_generations_per_month: 0, credits: Number(row.credits || 0) });
  return json({
    tier,
    cloud_generations_per_month: Number(row.subscription_generations_remaining || 0),
    credits: Number(row.credits || 0),
  });
}

export async function handlePayCheckout(request, env, ctx) {
  if (!env.DB) return json({ ok: false, error: "storage_unavailable" }, 503);
  const url = new URL(request.url);
  const requested = url.searchParams.get("plan") ?? url.searchParams.get("tier");
  const tier = requested && TIERS[requested] ? requested : null;
  if (!tier) return json({ ok: false, error: "unknown_tier" }, 400);
  const user = await resolveUser(request, env);
  if (!user) {
    const back = url.origin + "/api/pay/checkout?plan=" + encodeURIComponent(tier);
    return new Response(null, {
      status: 303,
      headers: { location: url.origin + "/api/auth/google/start?returnTo=" + encodeURIComponent(back), "cache-control": "no-store" },
    });
  }
  if (!waffoReady(env, tier)) return json({ ok: false, error: "waffo_not_connected" }, 503);
  const def = TIERS[tier];
  const merchantRef = "ord_" + crypto.randomUUID().replace(/-/g, "").slice(0, 20);
  try {
    await env.DB
      .prepare(
        "INSERT INTO orders (id, user_id, provider_order_id, tier_id, billing_period, amount_usd, status, environment, created_at) VALUES (?, ?, NULL, ?, ?, ?, 'pending', ?, ?)"
      )
      .bind(merchantRef, user.id, tier, def.period, Number(def.amountUsd), isProduction(env) ? "production" : "preview", new Date().toISOString())
      .run();
    const session = await waffoClient(env).checkout.anonymous.create({
      productId: env[def.productVar],
      currency: "USD",
      successUrl: url.origin + "/api/pay/return?ref=" + merchantRef,
      metadata: {
        shipsite_project_id: String(env.SHIPSITE_PROJECT_ID || ""),
        shipsite_tier_id: tier,
        order_ref: merchantRef,
      },
      orderMerchantExternalId: merchantRef,
    });
    if (!session || !session.checkoutUrl) throw new Error("waffo_no_checkout_url");
    await recordServerEvent(env.DB, {
      name: "checkout_started",
      path: "/api/pay/checkout",
      props: {
        plan: tier,
        amount_usd: Number(def.amountUsd),
        provider: "waffo",
        order_id: merchantRef,
        test: isProduction(env) ? undefined : true,
      },
      dedupeKey: merchantRef,
    });
    return new Response(null, { status: 302, headers: { location: session.checkoutUrl, "cache-control": "no-store" } });
  } catch {
    return json({ ok: false, error: "checkout_failed" }, 502);
  }
}

export async function handlePayReturn(request, env) {
  const ref = new URL(request.url).searchParams.get("ref") || "";
  if (!ref || !env.DB) return json({ status: "unknown" });
  const row = await env.DB.prepare("SELECT status FROM orders WHERE id = ?").bind(ref).first().catch(() => null);
  return json({ status: (row && row.status) || "unknown" });
}

function subscriptionReset(now) {
  return new Date(now.getTime() + THIRTY_DAYS_MS).toISOString();
}

async function settleOrder(db, siteOrderId, providerOrderId, tier, userId) {
  const now = new Date();
  const def = TIERS[tier];
  if (!def) return false;
  const settled = await db
    .prepare("UPDATE orders SET status = 'settled', provider_order_id = ?, settled_at = ? WHERE id = ? AND status = 'pending' RETURNING user_id")
    .bind(providerOrderId, now.toISOString(), siteOrderId)
    .first();
  if (!settled) return false;
  const owner = (settled && settled.user_id) || userId;
  if (!owner) return false;
  await ensureEntitlement(db, owner);
  if (def.kind === "subscription") {
    await db
      .prepare("UPDATE entitlements SET tier = ?, subscription_generations_remaining = ?, subscription_reset_at = ?, updated_at = ? WHERE user_id = ?")
      .bind(tier, def.monthlyQuota, subscriptionReset(now), now.toISOString(), owner)
      .run();
  } else {
    await db
      .prepare("UPDATE entitlements SET credits = credits + ?, updated_at = ? WHERE user_id = ?")
      .bind(def.creditAmount, now.toISOString(), owner)
      .run();
  }
  return true;
}

async function revokeOrder(db, order, refundId, paidEventProps) {
  const now = new Date().toISOString();
  const updated = await db
    .prepare("UPDATE orders SET status = 'refunded', refunded_at = ? WHERE id = ? AND status = 'settled' RETURNING user_id")
    .bind(now, order.id)
    .first();
  if (!updated || !updated.user_id) return;
  const def = TIERS[order.tier_id];
  await ensureEntitlement(db, updated.user_id);
  if (def && def.kind === "subscription") {
    await db
      .prepare("UPDATE entitlements SET subscription_generations_remaining = 0, updated_at = ? WHERE user_id = ?")
      .bind(now, updated.user_id)
      .run();
  } else if (def) {
    await db
      .prepare("UPDATE entitlements SET credits = MAX(0, credits - ?), updated_at = ? WHERE user_id = ?")
      .bind(def.creditAmount, now, updated.user_id)
      .run();
  }
  await recordServerEvent(db, {
    name: "refund",
    path: "/api/pay/webhook",
    props: { ...(paidEventProps || {}), refund_id: refundId || undefined },
    dedupeKey: `refund:${refundId || order.id}`,
  });
}

export async function handlePayWebhook(request, env, ctx) {
  let raw;
  try {
    raw = await request.text();
  } catch {
    return json({ ok: false, error: "unreadable_body" }, 400);
  }
  const signature = request.headers.get("x-waffo-signature");
  const credentials = waffoCredentials(env);
  if (!credentials.merchantId || !credentials.privateKey) return json({ ok: false, error: "waffo_not_connected" }, 503);
  let event;
  try {
    event = waffoClient(env).webhooks.verify(raw, signature);
  } catch {
    return json({ ok: false, error: "invalid_signature" }, 400);
  }
  const data = (event && event.data) || {};
  const metadata = data.orderMetadata || {};
  const eventLive = event.mode === "prod" || event.mode === "live";
  const modeMatches = eventLive === isProduction(env);
  const projectMatches = !metadata.shipsite_project_id || metadata.shipsite_project_id === env.SHIPSITE_PROJECT_ID;
  if (!modeMatches || !projectMatches) return json({ ok: true, ignored: true });

  const type = String(event.eventType || event.type || "");
  const tier = metadata.shipsite_tier_id;
  const providerOrderId = String(data.orderId || "");
  let siteOrder = null;
  if (metadata.order_ref) {
    siteOrder = await env.DB.prepare("SELECT id, tier_id, user_id, status, amount_usd FROM orders WHERE id = ?").bind(String(metadata.order_ref)).first().catch(() => null);
  }
  if (!siteOrder && providerOrderId) {
    siteOrder = await env.DB.prepare("SELECT id, tier_id, user_id, status, amount_usd FROM orders WHERE provider_order_id = ?").bind(providerOrderId).first().catch(() => null);
  }

  const refundId = String(data.refundId || providerOrderId);
  const paidEventProps = () => ({
    plan: siteOrder.tier_id,
    amount_usd: Number(siteOrder.amount_usd),
    provider: "waffo",
    order_id: siteOrder.id,
    test: isProduction(env) ? undefined : true,
  });
  try {
    const settleAndReport = async () => {
      const granted = await settleOrder(env.DB, siteOrder.id, providerOrderId, siteOrder.tier_id, siteOrder.user_id);
      if (!granted) return;
      const dedupe = `${providerOrderId}:${siteOrder.id}`;
      await recordServerEvent(env.DB, { name: "checkout_completed", path: "/api/pay/webhook", props: paidEventProps(), dedupeKey: dedupe });
      await recordServerEvent(env.DB, { name: "purchase", path: "/api/pay/webhook", props: paidEventProps(), dedupeKey: `purchase:${dedupe}` });
    };
    if ((type === "order.completed" || type === "checkout.completed") && siteOrder && siteOrder.status === "pending") {
      await settleAndReport();
    } else if ((type === "subscription.activated" || type === "subscription.renewed") && siteOrder && siteOrder.status === "pending") {
      await settleAndReport();
    } else if (type === "subscription.renewed" && siteOrder && siteOrder.status === "settled") {
      await settleAndReport();
    } else if (type === "refund.succeeded" && siteOrder) {
      await revokeOrder(env.DB, siteOrder, refundId, paidEventProps());
    }
  } catch {
    return json({ ok: true, retriable: true }, 500);
  }
  return json({ ok: true });
}

export async function handlePayPortal(request, env) {
  const user = await resolveUser(request, env);
  if (!user) return json({ ok: false, error: "auth_required" }, 401);
  if (!env.DB) return json({ ok: false, error: "storage_unavailable" }, 503);
  const purchased = await env.DB
    .prepare("SELECT id FROM orders WHERE user_id = ? AND status IN ('settled', 'refunded') LIMIT 1")
    .bind(user.id)
    .first()
    .catch(() => null);
  if (!purchased) return json({ ok: false, error: "no_purchase" }, 404);
  if (!waffoCredentials(env).merchantId || !waffoCredentials(env).privateKey || !env.WAFFO_STORE_ID) {
    return json({ ok: false, error: "portal_unavailable" }, 503);
  }
  try {
    const link = await waffoClient(env).auth.createCustomerPortalLink({ storeId: env.WAFFO_STORE_ID, buyerIdentity: user.id });
    const portalUrl = link && (link.portalUrl || link.url);
    if (!portalUrl) throw new Error("waffo_no_portal_url");
    return json({ ok: true, portal_url: portalUrl });
  } catch {
    return json({ ok: false, error: "portal_unavailable" }, 503);
  }
}
