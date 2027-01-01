# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
_(none yet)_

## Never do
_(none yet)_

## Product decisions
- 2027-01-01 · Events go to D1 binding DB, table shipsite_events (contract shape: id TEXT, name, path, props JSON text, occurred_at ISO, sid) via backend/site-api.mjs postEvents at /api/_site/events; legacy site_events rows are preserv — why: Repair finding: GA4 not on the live page and events still targeting legacy site_events; fixed and verified with local D1 write/read and migration applied to preview and production. (from run_eda9608b-3ce)

## Open issues
- 2026-12-30 · 本站质检车道在打开预览之前就因运行端临时浏览器通道连不上（公网名解析不出来）而停，自动恢复已耗尽。resume_lane 和 /runs 重试都被拒（qa_verdict_deferred：平台在处理，勿重启、勿再排跟进）。平台问题记录 SS-822E1DF1F36E 已存在，勿重复上报。预览本身可正常访问（首页 200，标题与内容为待发布版本）。 — why: 避免下次再走一遍会被拒的续跑/重试，也避免重复上报同一平台问题。 (from dijiang:turn_a9ef2d756aaa4803929f)
- 2026-12-29 · 设计阶段（2026-12-29）Cloudflare 浏览器时长用尽，首页首屏未能渲染，只过了 check_design 与静态检查；建站后请先按设计文档对照首屏截图。 — why: owner_browser_unavailable 让 render_draft 无法运行，首屏构图没有经过视觉核对。 (from run_86811718-9ae-design)

## Lessons
_(none yet)_
