// Functional gate for AI Audio Enhancer. Run by verify_live with SHIPSITE_URL and
// SHIPSITE_BROWSER (chromium | webkit); SHIPSITE_FIXTURES names the platform's real files.
import { chromium, webkit } from "playwright";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const URL_ = process.env.SHIPSITE_URL;
const BROWSER = process.env.SHIPSITE_BROWSER || "chromium";
const fixtures = process.env.SHIPSITE_FIXTURES ? JSON.parse(process.env.SHIPSITE_FIXTURES) : null;
if (!URL_) { console.error("SHIPSITE_URL missing"); process.exit(2); }
const pickFile = () => {
  if (fixtures) {
    const a = fixtures.assignments.find((x) => x.tool === "enhance-speech");
    const f = a ? fixtures.fixtures[a.fixture] : Object.values(fixtures.fixtures)[0];
    return { path: join(process.cwd(), fixtures.dir, f.file), truth: f.truth ?? {} };
  }
  return { path: join(process.cwd(), ".cache/fixtures/gettysburg-address.mp3"), truth: {} };
};

const controls = [], downloads = [], overflow = [], consoleErrors = [], failedRequests = [], realInput = [];
const browser = await (BROWSER === "webkit" ? webkit : chromium).launch();

async function run(name, ctxOpts, { real = false } = {}) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  const errors = [], failed = [];
  page.on("console", (m) => { if (m.type() === "error" && !/\[Report Only\]|report-only mode/.test(m.text())) errors.push(m.text().slice(0, 200)); });
  page.on("requestfailed", (r) => { if (r.url().startsWith(URL_) && !r.failure()?.errorText?.includes("ERR_ABORTED")) failed.push(r.url()); });
  page.on("response", (r) => { if (r.status() >= 400 && r.url().startsWith(URL_)) failed.push(`${r.status()} ${r.url()}`); });

  const t0 = Date.now();
  await page.goto(URL_, { waitUntil: "load" });
  const input = page.locator('input[type="file"]');
  await input.waitFor({ state: "attached", timeout: 30000 });
  const file = pickFile();
  if (!existsSync(file.path)) { console.error("fixture missing " + file.path); process.exit(2); }
  await input.setInputFiles(file.path);
  const pick = Date.now();
  await page.locator('[data-tool-output][data-state="working"], [data-tool-output][data-state="success"]').first().waitFor({ timeout: 10000 });
  // progress: a progressbar with a value while working
  const prog = await page.evaluate(() => {
    const p = document.querySelector('[role="progressbar"]');
    return p ? { now: p.getAttribute("aria-valuenow"), text: document.querySelector('[data-tool-output]')?.textContent?.slice(0, 120) } : null;
  });
  controls.push({ name: `${name} progress`, ok: !!prog && prog.now !== null, detail: `${prog?.now}% ${prog?.text?.slice(0, 60)}` });

  let finished = false, lastChange = Date.now(), lastText = "";
  const limit = real ? 8 * 60 * 1000 : 90 * 1000;
  while (Date.now() - pick < limit) {
    const st = await page.getAttribute("[data-tool-output]", "data-state");
    const txt = (await page.locator("[data-tool-output]").innerText()).slice(0, 200);
    if (txt !== lastText) { lastText = txt; lastChange = Date.now(); }
    if (st === "success") { finished = true; break; }
    if (st === "error") break;
    if (Date.now() - lastChange > 120000) break;
    await page.waitForTimeout(500);
  }
  const seconds = ((Date.now() - pick) / 1000) | 0;
  const state = await page.getAttribute("[data-tool-output]", "data-state");
  const resText = await page.locator("[data-tool-output]").innerText();
  const ok = state === "success" && resText.trim().length > 0;

  // downloads: every download link/button
  const dls = page.locator("[data-tool-output] a[download], [data-tool-output] a[href^='blob:'], [data-tool-output] button[data-clip]");
  const n = await dls.count();
  for (let i = 0; i < Math.min(n, 3); i++) {
    const el = dls.nth(i);
    const [d] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }).catch(() => null), el.click().catch(() => {})]);
    if (!d) { downloads.push({ name: `${name} ${i}`, ok: false, detail: "no download event" }); continue; }
    const p = await d.path();
    if (!p) { downloads.push({ name: `${name} ${i}`, ok: false, detail: "no path" }); continue; }
    const b = readFileSync(p);
    const head = b.subarray(0, 4).toString("latin1");
    downloads.push({ name: d.suggestedFilename(), ok: b.length > 10000 && (head === "ÿûàÄ" || head.startsWith("RIFF") || head.startsWith("ID3")), type: head === "ÿûàÄ" ? "MP3" : head, bytes: b.length });
  }

  // play twice, seek
  const plays = page.locator("[data-tool-output] button.ae-play");
  const pc = await plays.count();
  if (!pc) controls.push({ name: `${name} play`, ok: false, detail: "no play control" });
  for (let i = 0; i < pc; i++) {
    const b = plays.nth(i);
    await b.click();
    await page.waitForTimeout(1200);
    const s1 = await page.evaluate(() => [...document.querySelectorAll("audio")].map((a) => `${a.paused}:${a.currentTime.toFixed(2)}`).join(" "));
    const l1 = await b.getAttribute("aria-label");
    await b.click();
    await page.waitForTimeout(500);
    const s2 = await page.evaluate(() => [...document.querySelectorAll("audio")].map((a) => `${a.paused}:${a.currentTime.toFixed(2)}`).join(" "));
    const l2 = await b.getAttribute("aria-label");
    const seek = page.locator("[data-tool-output] input[type=range]").nth(i);
    let seekOk = null;
    if (await seek.count()) { await seek.fill("30"); seekOk = await seek.inputValue(); }
    controls.push({ name: `${name} play${i}`, ok: /false:/.test(s1) && /true:/.test(s2) && l1 !== l2, detail: `${s1} => ${s2} ${l1}/${l2}` });
    if (seekOk !== null) controls.push({ name: `${name} seek${i}`, ok: seekOk === "30", detail: `value ${seekOk}` });
  }

  // reset control
  const reset = page.locator("[data-tool-output] button", { hasText: /another|New file|Start over|Clear/i }).first();
  if (await reset.count()) {
    await reset.click();
    await page.waitForTimeout(500);
    const st2 = await page.getAttribute("[data-tool-output]", "data-state");
    controls.push({ name: `${name} reset`, ok: st2 !== "success", detail: `state ${st2}` });
  }

  const geom = await page.evaluate(() => {
    const q = (s) => document.querySelector(s)?.getBoundingClientRect();
    return { innerHeight, scrollW: document.documentElement.scrollWidth, start: q('[data-jtbd-action]')?.bottom, output: q("[data-tool-output]")?.bottom, download: q("[data-tool-output] a[download], [data-tool-output] button[data-clip]")?.bottom, file: q('input[type="file"]')?.bottom };
  });
  if (geom.scrollW > ctxOpts.viewport.width) overflow.push(`${name} ${geom.scrollW}>${ctxOpts.viewport.width}`);
  controls.push({ name: `${name} first screen`, ok: geom.start <= geom.innerHeight && geom.file <= geom.innerHeight, detail: JSON.stringify(geom) });
  consoleErrors.push(...errors.map((e) => `${name}: ${e}`));
  failedRequests.push(...failed.map((e) => `${name}: ${e}`));
  if (real) {
    const dur = await page.evaluate(() => { const a = document.querySelector("audio"); return a ? a.duration : null; });
    realInput.push({ tool: "enhance-speech", fixtures: fixtures ? fixtures.assignments.filter((a) => a.tool === "enhance-speech").map((a) => a.fixture) : [], ok: ok || (state === "working" && Date.now() - lastChange < 120000), finished, seconds, detail: `state ${state}; ${resText.replace(/\s+/g, " ").slice(0, 80)}; duration ${dur}` });
  }
  await page.screenshot({ path: `shots/verify-${name}.jpg`, type: "jpeg", quality: 60 });
  await ctx.close();
  return ok;
}

await run("desktop", { viewport: { width: 1440, height: 900 } }, { real: BROWSER === "chromium" });
await run("phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
// other pages: open, no overflow, contact form present
for (const r of ["/pricing/", "/contact/", "/privacy/", "/terms/", "/cookies/", "/refund/"]) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = []; page.on("console", (m) => { if (m.type() === "error" && !/Report Only|report-only/.test(m.text())) errs.push(m.text().slice(0, 150)); });
  const resp = await page.goto(URL_.replace(/\/$/, "") + r, { waitUntil: "load" });
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  const hasForm = r !== "/contact/" || !!(await page.locator("form[data-shipsite-contact] textarea[name=message], form[data-shipsite-contact] input[name=email]").count());
  controls.push({ name: r, ok: resp.status() < 400 && sw <= 1440 && hasForm, detail: `${resp.status()} scrollW ${sw} form ${hasForm}` });
  consoleErrors.push(...errs.map((e) => `${r}: ${e}`));
  await page.close();
}
await browser.close();
console.log("VERIFY_LIVE " + JSON.stringify({ controls, downloads, overflow, consoleErrors, failedRequests, realInput }));
process.exit(controls.every((c) => c.ok) && downloads.every((d) => d.ok) && overflow.length === 0 && consoleErrors.length === 0 && failedRequests.length === 0 ? 0 : 1);
