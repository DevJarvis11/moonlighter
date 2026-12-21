Phase 2, part C: the Morning Report ("The Night Shift Gazette") and its Omega "Night Editor" agent. Self-contained; do not re-read the whole plan. Write failing tests first. Do NOT run pnpm install/add, docker, network or inline-code commands; do not browse node_modules. No network/Postgres in your sandbox: unit-test with fakes. Do not commit. No new dependencies: plain template strings for HTML.

## Files
- apps/crew/src/agents/editor.ts + editor.test.ts
- apps/crew/src/report/data.ts (loadReportData) , apps/crew/src/report/render.ts + render.test.ts
- apps/crew/src/main.ts: add command `report [--night <id>]` (default: latest night). Writes `reports/<nightId>.html` and `reports/<nightId>.md`, prints both paths.

## Data (data.ts): `loadReportData(db, nightId): Promise<ReportData>`
`ReportData = { nightId, startedAt, endedAt, status, debtBefore, debtAfter, merged: Item[], parked: Item[], failed: Item[], incidents: { issueKey, prNumber, revertPr }[], costUsd, budgetUsd, tirionRuns, heartbeats, hours }` where `Item = { issueKey, rule, file, line, message, prNumber, prUrl, reason, attempts }`. Read the nights row, work_items touched this night (any event with workItemId for this night), and events: "night.finished" (summary with debtBefore/After), "tirion.finished" + "omega.spend" (costUsd), "incident.post_merge_failed", "heartbeat", "night.started" (budgetUsd if present). prUrl = `https://github.com/<owner>/<repo>/pull/<n>` from cfg.target. Keep data.ts thin; no unit test needed for it.

## Night Editor agent (editor.ts) — an Omega agent
- `editorSpec(modelId)`: name "night-editor", tools [], instructions: you are the editor of a morning report for a developer; given the night's JSON facts, return ONLY JSON `{ "headline": string (<= 90 chars, plain, specific, no hype, no emoji), "lessons": string[] (0-3 items, each <= 140 chars, concrete things learned from parked/failed items; empty if nothing failed) }`; never invent numbers, use only the facts given.
- `writeEditorial(model, data): Promise<{ headline: string; lessons: string[]; source: "agent" | "fallback" }>` runs it with runAgent (same pattern as apps/crew/src/agents/reviewer.ts: strip think tags and code fences, Zod-parse). On any error or invalid JSON use the deterministic fallback: headline `Overnight the crew merged ${n} fixes and paid down ${debtBefore - debtAfter} minutes of debt.` (n=0: `A quiet night: no fixes merged.`), lessons = unique parked reasons (max 3), source "fallback".
- editor.test.ts with scriptedModel from "@future-agi/omega-core/testing" (see reviewer tests): valid JSON -> agent; garbage -> fallback; headline over 90 chars -> fallback.

## Rendering (render.ts): `renderReport(data, editorial): { html: string; md: string }` (pure)
Design brief from the owner, follow exactly: minimal, professional, Apple-like; ghost purple and black with shades of those.
- Tokens (CSS custom properties): --black #000000 (page), --graphite #16151C (raised surfaces), --ghost #B9A7F5 (the only accent), --mist #EEEAF8 (primary text), --dusk #8C87A0 (secondary text), --rose #E39AB0 (incidents only). Font: `-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Segoe UI Variable", system-ui, sans-serif`; `font-variant-numeric: tabular-nums` for numbers. Type scale: 13 / 15 / 17 / 22 / 40 px; weights 400 and 600 only; headline letter-spacing -0.02em.
- Layout: one column, max-width 680px, left aligned, generous whitespace (sections 64px apart), NO cards, NO borders/hairlines between sections, NO shadows, NO gradients, NO all-caps labels, NO middle-dot meta strings, NO arrows in link text, NO numbered markers, NO emoji. Border-radius only on the debt bar (999px).
- Order:
  1. Small line: "The Night Shift Gazette" then the date (e.g. "Tuesday 22 December") in --dusk.
  2. Hero: editorial.headline at 40px --mist.
  3. The one bold element: a debt bar. A 6px tall track (--graphite) full width; a --ghost fill whose width = debtAfter/debtBefore of the track; below it one line: `Debt ${debtBefore} → ${debtAfter} minutes` (render the arrow only here, as a real "→" character inside the sentence) and `${merged.length} fixes merged`. If debtBefore <= 0, omit the bar.
  4. Section "Merged": a list; each row: file:line (mist), rule and message (dusk, 13px), PR link "#123" in --ghost.
  5. Section "Needs your coffee": parked + failed items with the reason in plain words; empty state text "Nothing needs you this morning."
  6. Section "What went wrong": incidents (rose) and failed items; empty state "Nothing broke overnight."
  7. Section "Cost": `$${costUsd.toFixed(2)} of $${budgetUsd} budget` plus a 2px track with --ghost fill = cost/budget; tirion runs; hours run.
  8. Section "Lessons": editorial.lessons as a plain list; omit section if empty.
  9. Footer in --dusk 13px: "Made overnight by Moonlighter. Every change by Tirion, every merge passed SonarQube."
- Section headings: 17px weight 600, sentence case. Links: --ghost, no underline until hover, visible :focus-visible outline in --ghost. `@media (prefers-reduced-motion)` safe (no animation at all is fine). Responsive: 20px side padding under 720px.
- Everything escaped with an `escapeHtml` helper (file paths and Sonar messages contain < and &).
- md: the same content as Markdown (for Discord/GitHub), no styling.
- render.test.ts: contains headline; escapes `<script>` in a message; empty states shown when lists are empty; bar width style matches debtAfter/debtBefore (e.g. 600/675 -> "88.9%"); no `text-transform: uppercase` in the CSS; md contains each merged PR link.

Run `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` until all pass, in this one turn. Do not stop to announce next steps; do not skip tests. Reply with files changed and final output.

Cost note: keep this run focused. Read only the files you need (reviewer.ts for the agent pattern, main.ts for wiring, packages/db/src/schema.ts for columns). No cat -A, no command substitution, no inline interpreters (denied; they end your run).
