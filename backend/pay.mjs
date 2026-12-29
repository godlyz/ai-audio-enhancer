const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" } });

/**
 * Payment routes while the site launches free first. Nothing is for sale until the owner connects a payment
 * platform and approves go-live, so checkout creates no order and the webhook grants nothing.
 */
export const SALES_CLOSED = true;

const FREE_PLAN = {
  id: "free",
  name: "Free",
  price: 0,
  period: "none",
  limits: { fileMb: 100, minutes: 20, filesAtOnce: 1, formats: ["mp3", "wav"] },
};

export async function payStatus(env) {
  return json({ ready: false, mode: "setup", keysBound: false, publicSalesAllowed: false, project: env?.SHIPSITE_PROJECT_ID ?? null, products: [] });
}

export async function getPlan(request) {
  if (request && request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  return json({ plan: "free", publicSalesAllowed: false, plans: [FREE_PLAN] });
}

export async function payCheckout() {
  return json({ error: "sales_closed", message: "Paid plans are not on sale yet. The enhancer on the home page is free." }, 503);
}

export function payReturn(request) {
  const url = new URL(request.url);
  url.pathname = "/pricing/";
  url.search = "";
  return Response.redirect(url.toString(), 302);
}

export function payPortal(request) {
  if (request && request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  return json({ error: "sales_closed", message: "No subscription to manage: paid plans are not on sale yet." }, 403);
}

export function payWebhook(request) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  // Acknowledge and do nothing: with no signing secret and no live checkout there is no order to grant.
  return json({ received: true, granted: false });
}
