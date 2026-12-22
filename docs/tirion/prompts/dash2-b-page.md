# Mission Control v2, part B: the redesigned page

Rewrite `apps/crew/src/dashboard/page.ts` (`export function renderDashboardPage(): string`, still one self-contained HTML document, inline CSS and JS, no external requests except to its own `/api/*`). Update `apps/crew/src/dashboard/page.test.ts` to match. Touch no other file, except one fix in `apps/crew/src/dashboard/server.test.ts`: the test "returns 400 for invalid report id" fetches `/reports/../etc/passwd`, which fetch normalises to `/etc/passwd` (404). Request `/reports/..%2Fetc%2Fpasswd.html` instead and keep expecting 400. Add no dependencies.
Run `pnpm --filter @moonlighter/crew exec vitest run src/dashboard --testTimeout=8000 --hookTimeout=8000 --maxWorkers=2 --minWorkers=1` (always with these timeouts), `pnpm -w lint --force`, `pnpm -w typecheck --force`.

Already built (read them, do not change them):
- `src/dashboard/state.ts`: `DashboardState` (night incl. `lastActivityAt`, now incl. `phase` and `stepIndex`, counts, debt, spend, prs, timeline newest first).
- `src/dashboard/history.ts`: `DashboardHistory` (totals, nights, prs, queued).
- `src/dashboard/control.ts`: `RunStatus` (state idle|running|stopping|interrupted, canStart, canStop, canPullPlug, startLabel, stopFilePresent, defaults {hours, budgetUsd}).
- `src/dashboard/server.ts`: `GET /api/stream` (SSE, each message `{ live: DashboardState, control: RunStatus | null }`), `GET /api/history`, `GET /api/control`, `POST /api/run/start` body `{hours, budgetUsd}`, `POST /api/run/stop`, `POST /api/run/kill`. Every POST must send header `x-mission-control: 1` and `content-type: application/json`; errors come back as `{error}` with 400/403/409.
- `src/dashboard/explainer.ts`: `explainerHtml()`, `explainerCss()`, `explainerJs()`; embed all three for the "How it works" tab.
- `RunStatus` also has `source: "dashboard" | "terminal" | null` and `pids`. Runs started with `pnpm crew run` in a terminal show as running too and can be stopped or killed from the page.
- `GET /api/log?night=<id>&limit=<n>` -> `{ path, sizeBytes, lineCount, lines: [{time, level, event, msg, data, malformed?}] }` newest first (404 when the night has no log).
- `GET /api/proof?night=<id>` -> `{ path, first, last, span: {hours, minutes}, largestGap, nightIds, events, checks: [{name, passed, reason, skipped?}], command }`.
- `GET /api/reports` -> `[{ nightId, html, md }]`; the Morning Report files are served at those URLs.

## Keep (existing tests check these)
The CSS variables `--black: #000000; --graphite: #16151C; --ghost: #B9A7F5; --mist: #EEEAF8; --dusk: #8C87A0; --rose: #E39AB0;`, the font stack `-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Segoe UI Variable", system-ui, sans-serif`, monospace `ui-monospace, "SF Mono", Menlo, monospace` for file paths, `font-variant-numeric: tabular-nums` on numbers, a `prefers-reduced-motion` rule that turns transitions and animations off, `:focus-visible` outlines in --ghost, max-width 1120px container, the title "Mission Control", EventSource on /api/stream, "Debt not measured yet" when debt.before is 0, "$X spent" when the budget is 0, the PR table inside an overflow-x:auto wrapper, the Rule column hidden under 600px, word-break on file cells, and never `text-transform: uppercase`.

## Name and icons
The product is called Moonlighter. The top bar shows a small crescent-moon icon in --ghost followed by "Moonlighter" (17px, 600) and, after a thin divider, "Mission Control" in --dusk. The document title is "Moonlighter · Mission Control".
Use small inline SVG line icons (24x24 viewBox, rendered 16–18px, stroke currentColor, stroke-width 1.75, round caps and joins, no fill, aria-hidden="true", always next to a visible text label; write the paths yourself, no icon library): moon (brand), activity (Live tab), clock (History tab), book-open (How it works tab), play (Start/Resume), square (Stop), zap (Pull the plug), gauge (Debt), coins (Spend), timer (Time), git-pull-request (Pull requests), list (Up next), file-text (Run log and Morning Report links), shield-check (Proof), check (passed check, ghost) and x (failed check, rose), terminal (source: terminal) and monitor (source: Mission Control). Keep them quiet: --dusk by default, --ghost only on the active tab, the primary button and passed checks.

## Look
Apple-like, calm, black and ghost purple. Big type, lots of space, hairline separators (1px rgba(238,234,248,0.08)) instead of boxes; only the control panel and tables sit on --graphite with a 14px radius. Sentence case, no emoji, no gradients, no shadows, no all-caps labels. The one memorable element is the live pipeline: everything else stays quiet.
Type scale: status headline 56px / 600 / letter-spacing -0.03em (40px under 600px); section headings 22px / 600; body 15px; secondary 13px in --dusk.

## Layout
Top bar: "Mission Control" (left), tabs "Live", "History", "How it works" (role=tablist, arrow keys move between tabs, the URL hash #live/#history/#how selects the tab and survives a reload), and on the right a small connection indicator: ghost dot + "Live" when the stream is open, dusk dot + "Reconnecting" when it is not (EventSource reconnects on its own; also show the time of the last update, e.g. "updated 12:04:31").

### Live tab
1. Hero: left side a status headline and one line under it; right side the control panel.
   Headline by state: running -> the current step from live.now.step (e.g. "Waiting for SonarQube"), or "Between jobs" when running with no current item; stopping -> "Stopping after this step"; interrupted -> "Interrupted"; idle -> "Off duty".
   Line under it: running/stopping -> "<file> · <rule>" of the current item, else "Started <HH:MM>, <elapsed> of <hours> h"; interrupted -> "The last night did not finish. Resume continues it from its last checkpoint."; idle -> last night summary "Last night: <merged> merged, debt <before> to <current> minutes, $<spend>" (or "No nights yet" when there is no night).
   A small ghost dot left of the headline pulses slowly (2.4 s, opacity only) while running; static otherwise; rose when interrupted.
2. Control panel (graphite):
   - idle or interrupted: two number inputs with labels "Hours" (min 1, max 12, step 1, default control.defaults.hours) and "Budget, USD" (min 0.5, max 20, step 0.5, default control.defaults.budgetUsd), and a primary button with control.startLabel ("Start night" / "Resume night"). Note under it in dusk: "Runs pnpm crew run on this machine. Keep the laptop awake."
     If control.stopFilePresent, also show "A STOP file is present. Starting clears it."
   - running: button "Stop after this step" (secondary) with the note "The crew finishes the current step, then stops." and, only if control.canPullPlug, a rose-outlined button "Pull the plug" with the note "kill -9 on the crew process, for the crash test. Resume continues from the last checkpoint." It asks for confirmation with a native confirm(): "Kill the crew process now? It will resume from its last checkpoint when you press Resume night."
   - stopping: disabled button "Stopping…".
   - When control is null (not configured), hide the panel.
   Every button disables itself while its request is in flight. Show the server's message or error in a small status line under the buttons (role=status, aria-live=polite); errors in rose. After a successful action, fetch /api/control and re-render immediately; the stream also keeps it fresh.
3. Pipeline (the memorable element): 7 stages in a row: "Prepare", "Fix", "Verify", "Review", "Pull request", "Quality gate", "Merge", joined by a thin line. Stages before live.now.stepIndex are mist, the active one is ghost with a soft ghost ring that breathes while running, later ones dusk. A ghost "packet" dot slides along the line to the active stage (CSS transition on transform, 600 ms). With no current item, all stages are dusk and the line is dim. Under 760px it becomes a vertical list.
4. Numbers row (four columns, two on tablets, one on phones), each a label in dusk, a big number, and a thin bar:
   - "Debt" `<current>` minutes, bar = current / before, caption "from <before>" (or "Debt not measured yet").
   - "Spend" `$<usd>` with bar usd/budget and caption "of $<budget>" (or "$X spent" with no bar when the budget is 0).
   - "Time" `<elapsed>` of `<hours> h` with a bar.
   - "Outcomes": "<merged> merged · <awaitingApproval> awaiting approval · <parked> parked · <failed> failed · <queued> queued" as a small list.
   Also "Last heartbeat <n> min ago" in dusk under the numbers when running.
5. Two columns (stack under 900px):
   - Left, "Live feed": live.timeline, newest first, time HH:MM:SS in dusk + text. New entries (not seen before) fade in once (400 ms). Show at most 40.
   - Right, "Up next": first 6 of history.queued (file in mono, rule in dusk, effort "<n> min"); empty -> "The queue is empty. The scout refills it when a night starts." Then "Pull requests": live.prs as a compact list linking to GitHub (target=_blank rel=noopener) with a status pill: merged (ghost), awaiting approval (mist outline), parked (dusk), failed (rose).

6. Source and proof row (two columns, stack under 900px):
   - "Run log" (file-text icon): the path (mono, e.g. runs/2026-12-21-2300.jsonl) with a "Copy path" button, size and line count, a checkbox "Hide heartbeats" (checked by default), and the last 60 lines from /api/log for the current night, newest first: time, event name in ghost mono, msg in mist, the first 120 characters of JSON data in dusk mono. Refresh every 5 s while the Live tab is visible. When there is no log: "No log for this night yet."
   - "Proof" (shield-check icon): from /api/proof for the current night: first and last timestamp, span "<h> h <m> min", largest gap, and each check as a row with a check (ghost) or x (rose) icon, its name and reason. A progress bar for span toward 6 h. The verify command in a mono box with a "Copy" button. Refresh every 60 s and on "Re-check".
   Also show, in the control panel when running, "Started from Mission Control" (monitor icon) or "Started in a terminal" (terminal icon), from control.source.

### History tab
- Totals strip: "<nights> nights", "<merged> merged", "<awaitingApproval> awaiting approval", "<debtReducedMin> minutes of debt removed", "$<costUsd> model spend (Tirion's estimate)".
- A small inline SVG bar chart "Merged per night" (one bar per night, oldest left, ghost bars, value labels, night id under each bar, no library), hidden when there are no nights.
- Nights table: Night, Started (date and HH:MM), Duration, Merged, Parked, Failed, Debt (before → after), Spend, Stopped by, and links: "Report" (opens the Morning Report from /api/reports in a new tab, only when it exists), "Log" and "Proof" (switch to the Live tab's log/proof panels for that night; the panels then show a "Showing night <id> · Back to current" line). Unknown values show "—".
- All pull requests table (inside overflow-x:auto): PR (link), File (mono, word-break), Rule (hidden under 600px), Status pill, Night.
- Fetch /api/history when the tab opens and every 30 s while it is visible, and also whenever a live message shows a different night id or a different merged count.

### How it works tab
`<style>` includes explainerCss(); the tab panel contains explainerHtml(); a `<script>` includes explainerJs() after the main script.

## Behaviour details
- Render all user-supplied text (file names, rules, timeline text, error messages) with textContent, never innerHTML.
- Times: show local time (toLocaleTimeString with hour/minute/second, 24 h).
- Keep the page readable from 360px to 1440px wide.
- Do not poll /api/state; the stream drives the Live tab.

## Tests (page.test.ts)
Keep the existing assertions that still apply and add: the brand text "Moonlighter" and the title "Moonlighter · Mission Control", at least 10 inline `<svg` icons with `aria-hidden="true"`, fetches to `/api/log`, `/api/proof`, `/api/reports`, the texts "Run log", "Proof", "Hide heartbeats", "Started in a terminal", the three tabs with role=tab, `#how` panel containing the explainer heading "How Moonlighter works", the controls text "Start night", "Stop after this step", "Pull the plug", the header `x-mission-control`, fetches to `/api/run/start`, `/api/run/stop`, `/api/run/kill`, `/api/history`, the pipeline stage names, "Off duty", "Up next", "Merged per night", no `innerHTML =` assignments that use data variables (assert the source has no `innerHTML = ` followed by a template that contains `${` from live data, or simply that `innerHTML` appears at most for clearing, e.g. `innerHTML = ""`), and that `new Function` accepts every inline <script> body (valid syntax).
