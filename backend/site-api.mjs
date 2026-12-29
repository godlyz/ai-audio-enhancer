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
async function postEvents(request, env) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, { Allow: "POST" });
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const name = typeof body?.name === "string" ? body.name.slice(0, 64) : "";
  if (!/^[a-z_]+$/.test(name)) return json({ error: "invalid_event" }, 400);
  const props = { ...(body.props && typeof body.props === "object" ? body.props : {}) };
  delete props.sid;
  delete props.attempt_id;
  delete props.checkout_id;
  delete props.session_id;
  if (env.DB) {
    try {
      await env.DB.prepare("INSERT INTO site_events (name, path, props, created_at) VALUES (?, ?, ?, ?)")
        .bind(name, String(body.path ?? "").slice(0, 512), JSON.stringify(props), new Date().toISOString())
        .run();
    } catch {
      /* the event is aggregate only: a lost row never blocks the page */
    }
  }
  return json({ ok: true });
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
