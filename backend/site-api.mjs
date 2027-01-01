import { handleShipsiteAuth } from "../lib/shipsite-auth.mjs";
import { handleShipsiteRelay } from "../lib/shipsite-relay.mjs";
import { handleContact } from "./contact.mjs";
import { getPlan, payStatus, payCheckout, payReturn, payWebhook, payPortal, SALES_CLOSED } from "./pay.mjs";

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });

/** Aggregate task events from the pages: {name, path, props, sid}; identifiers are never stored. */
const EVENT_NAME = /^[a-z][a-z0-9_]{1,39}$/;
/** Server-only funnel events: only the Worker writes these (evs_ ids); the page route refuses them with a 400. */
const SERVER_ONLY_EVENTS = new Set([
  "checkout_started",
  "checkout_completed",
  "purchase",
  "refund",
  "paid_task",
  "checkout_error",
  "checkout_expired",
  "payment_failed",
]);
const SID = /^[0-9a-f]{16}$/;
const eventId = () =>
  "evt_" + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");

/** Per-visitor rate limit, keyed on Shipsite's visit header when present (contact.mjs's limited() pattern). */
const eventSends = new Map();
function eventLimited(key) {
  const now = Date.now();
  const recent = (eventSends.get(key) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= 240) return true;
  recent.push(now);
  eventSends.set(key, recent);
  if (eventSends.size > 5000) eventSends.clear();
  return false;
}

async function postEvents(request, env) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, { Allow: "POST" });
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const visitKey = request.headers.get("x-shipsite-qa-visit") || (request.headers.get("cf-connecting-ip") ?? "local");
  if (eventLimited(visitKey)) return json({ error: "rate_limited" }, 429);
  const rows = Array.isArray(body?.events) ? body.events : [body];
  const inserts = [];
  for (const item of rows) {
    const name = typeof item?.name === "string" ? item.name.slice(0, 64) : "";
    if (SERVER_ONLY_EVENTS.has(name)) return json({ error: "server_only_event", name }, 400);
    if (!EVENT_NAME.test(name)) return json({ error: "invalid_event", name }, 400);
    // Aggregate only: no identifier is ever kept. A consenting session's own sid
    // moves to its column; the kit's site_version_id and the probe, retry and
    // funnel tags stay in props.
    const sid = typeof item?.sid === "string" && SID.test(item.sid) ? item.sid : "";
    const props = { ...(item?.props && typeof item.props === "object" ? item.props : {}) };
    delete props.sid;
    delete props.session_id;
    delete props.checkout_id;
    if (!sid) delete props.attempt_id;
    inserts.push(
      env.DB.prepare("INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?, ?, ?, ?, ?, ?)").bind(
        eventId(),
        name,
        String(item?.path ?? "").slice(0, 512),
        JSON.stringify(props).slice(0, 8000),
        new Date().toISOString(),
        sid,
      ),
    );
  }
  try {
    await env.DB.batch(inserts);
  } catch {
    /* the event is aggregate only: a lost row never blocks the page */
  }
  return json({ ok: true }, 202);
}

/**
 * Everything under /api/: the plan, payments (closed until the owner opens sales), the contact form,
 * the kit's sign-in and relay routes. Returns null when the request is not an API call.
 */
export async function siteApi(request, env, ctx) {
  const url = new URL(request.url);
  const { pathname } = url;
  const isApi = pathname === "/api" || pathname.startsWith("/api/");
  if (!isApi) {
    // a page without its trailing slash answers 308 to the slash form
    const last = pathname.split("/").pop() ?? "";
    if (
      pathname !== "/" &&
      !pathname.endsWith("/") &&
      !pathname.startsWith("/_next/") &&
      !pathname.startsWith("/_shipsite/") &&
      !last.includes(".") &&
      (request.method === "GET" || request.method === "HEAD")
    ) {
      const next = new URL(url);
      next.pathname = pathname + "/";
      return Response.redirect(next.toString(), 308);
    }
    return null;
  }
  const h = { "X-Robots-Tag": "noindex, nofollow" };
  if (pathname === "/api/_site/events") return postEvents(request, env);
  if (pathname === "/api/_site/contact") return handleContact(request, env, pathname);
  if (pathname === "/api/pay/plan") return getPlan();
  if (pathname === "/api/pay/status") return payStatus(env);
  if (pathname === "/api/pay/checkout") return payCheckout();
  if (pathname === "/api/pay/return") return payReturn(request);
  if (pathname === "/api/pay/webhook") return payWebhook(request, env);
  if (pathname === "/api/pay/portal") return payPortal(request);
  const auth = await handleShipsiteAuth(request, env, ctx);
  if (auth) return auth;
  const relay = await handleShipsiteRelay(request, env, ctx);
  if (relay) return relay;
  return json({ error: "not_found" }, 404, h);
}
