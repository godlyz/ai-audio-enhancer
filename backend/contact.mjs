const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers } });

const messageId = () =>
  "msg_" + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");

/** Per-visitor rate limit: 5 messages an hour. On a preview QA's visit header is the key. */
const sends = new Map();
function limited(key) {
  const now = Date.now();
  const recent = (sends.get(key) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= 5) return true;
  recent.push(now);
  sends.set(key, recent);
  if (sends.size > 5000) sends.clear();
  return false;
}

export async function handleContact(request, env, path) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, { Allow: "POST" });
  if (!env.DB) return json({ error: "not_connected", message: "The message store is not connected yet." }, 503);
  let form;
  try {
    form = await request.json();
  } catch {
    return json({ error: "bad_request", message: "Send the form as JSON." }, 400);
  }
  const message = String(form?.message ?? "").trim();
  const email = String(form?.email ?? "").trim();
  if (message.length < 3 || message.length > 20000) return json({ error: "message_required", message: "Add a message of up to 20,000 characters." }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "email_required", message: "Add an email address the reply can go to." }, 400);
  const url = new URL(request.url);
  const key = request.headers.get("x-shipsite-qa-visit") || (request.headers.get("cf-connecting-ip") ?? "local");
  if (limited(key)) return json({ error: "rate_limited", message: "Several messages were sent from this connection just now. Try again in a few minutes." }, 429);
  const payload = { name: String(form?.name ?? "").trim().slice(0, 200), email, message, page: path };
  try {
    await env.DB.prepare("INSERT INTO shipsite_contact_messages (id, path, payload, created_at) VALUES (?, ?, ?, ?)")
      .bind(messageId(), path, JSON.stringify(payload), new Date().toISOString()).run();
  } catch (error) {
    console.error("contact-store-failed", error?.message);
    return json({ error: "store_failed", message: "The message could not be stored. Please try again." }, 500);
  }
  return json({ ok: true, message: "Your message is stored. The site's owner replies to the email you gave." });
}

export async function handleEvents(request, env, path) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, { Allow: "POST" });
  if (!env.DB) return json({ ok: false }, 202);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const name = String(body?.name ?? "").slice(0, 80);
  if (!name) return json({ error: "bad_request" }, 400);
  // Aggregate only: the session id and any attempt identifier that came along are dropped here.
  const props = { ...(body?.props ?? {}) };
  for (const k of Object.keys(props)) if (/sid|attempt|session|email/i.test(k)) delete props[k];
  if (env.SHIPSITE_EVENT_VERSION) props.site_version_id = env.SHIPSITE_EVENT_VERSION;
  try {
    await env.DB.prepare("INSERT INTO site_events (name, path, props, created_at) VALUES (?, ?, ?, ?)")
      .bind(name, String(body?.path ?? path).slice(0, 300), JSON.stringify(props).slice(0, 8000), new Date().toISOString()).run();
  } catch (error) {
    console.error("events-store-failed", error?.message);
  }
  return json({ ok: true }, 202);
}
