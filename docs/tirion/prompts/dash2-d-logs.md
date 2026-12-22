# Mission Control v2, part D: terminal runs, run log and proof

Parts A and C are done (read apps/crew/src/dashboard/control.ts, server.ts, state.ts, history.ts and their tests first). Change only:
control.ts + control.test.ts, server.ts + server.test.ts, main.ts (dashboard block only). Do not touch page.ts, page.test.ts, explainer.ts, night.ts, scripts/, .env files, lockfiles or CI. No new dependencies.
ALWAYS run tests with timeouts: `pnpm --filter @moonlighter/crew exec vitest run src/dashboard --testTimeout=8000 --hookTimeout=8000 --maxWorkers=2 --minWorkers=1`. Then `pnpm -w typecheck --force` and `pnpm -w lint --force`.

## 0. First fix the current lint errors
`pnpm -w lint --force` reports errors (unused vars, template literals with numbers, an unnecessary assertion) in: apps/crew/src/dashboard/control.test.ts, apps/crew/src/dashboard/control.ts, apps/crew/src/dashboard/history.ts, apps/crew/src/main.ts. Fix them without changing behaviour (wrap numbers in String(...)). You may edit those files for this.

## 1. Runs started in a terminal count too (control.ts)
A night can be started either from Mission Control or with `pnpm crew run` in a terminal. Both must show as running and both can be stopped from the dashboard.
- Add dep `listCrewPids: () => number[]`. Default: read every /proc/<pid>/cmdline, split on "\0", and return pids whose args contain an element ending in "apps/crew/src/main.ts" (or "main.ts" inside apps/crew) followed later by the element "run" exactly. Never include the current process (process.pid). Errors reading a pid are skipped.
- `RunStatus` gains `source: "dashboard" | "terminal" | null` (dashboard when the pid-file pid is alive and matches, terminal when only listCrewPids finds processes, null when nothing runs) and `pids: number[]`.
- running is true when a dashboard pid is alive, or listCrewPids() is non-empty, or the db rule from part A says so.
- canPullPlug = some crew pid is alive (either source). pullPlug(): dashboard source -> killGroup(pid) as before; terminal source -> send SIGKILL to every pid from listCrewPids() (new dep `killPid: (pid) => void`, default process.kill(pid, "SIGKILL")). Return `{ ok: true, pids }`. With no live crew process -> ControlError(409, "No crew process is running.").
- stop() keeps writing the STOP file; it works for both sources.
- Tests with fakes for: terminal-only run (source terminal, canStop, canPullPlug), kill of terminal pids, current pid excluded, cmdline parsing (a `pnpm crew dashboard` cmdline must NOT match; `node .../tsx/dist/cli.mjs apps/crew/src/main.ts run --hours 7` must match).

## 2. Run log, proof and reports (server.ts)
`createDashboardServer` gains optional `files?: { runsDir: string; reportsDir: string; verifyScript: string }`. All routes below return 404 when `files` is not configured.
- Night ids in query strings must match `/^\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?$/`, otherwise 400 `{error:"Bad night id"}`. Never build a path from anything else.
- GET /api/log?night=<id>&limit=<n> (limit 1..500, default 200): read `<runsDir>/<id>.jsonl`; 404 `{error:"No log for this night"}` if missing. Return `{ path: "runs/<id>.jsonl", sizeBytes, lineCount, lines }` where lines are the last `limit` lines, newest first, each `{ time, level, event, msg, data }` (time as given in the line: ISO string or epoch ms; malformed lines become `{ msg: "<raw text, max 300 chars>", malformed: true }`).
- GET /api/proof?night=<id>: dynamically import the pure functions from `verifyScript` (`await import(pathToFileURL(verifyScript).href)`: parseLines, computeSpansAndGaps, evaluateChecks) and return `{ path, first, last, span, largestGap, nightIds, events, checks, command: "pnpm verify:run runs/<id>.jsonl --repo <owner>/<repo>" }` using the same calls as the script's main (read scripts/verify-run.mjs to match exactly). Owner/repo come from a new optional option `target: { owner, repo }`. Errors -> 500 `{error}`.
- GET /api/reports: list the `reportsDir` files named `<nightId>.html`, newest first: `[{ nightId, html: "/reports/<id>.html", md: "/reports/<id>.md" | null }]` (md only if that file exists).
- GET /reports/<id>.html and /reports/<id>.md: serve the file (text/html or text/markdown; charset utf-8), 404 if missing, 400 if the id does not match.
- Tests: use a temp dir under `.test-tmp/` with a small jsonl (3 lines incl. one malformed), a fake verify script module written to the temp dir that exports the three functions, and a report file. Cover 400 for `../etc/passwd`-style ids, 404s, limit, newest-first order, proof shape, report listing and serving.

## 3. main.ts dashboard block
Pass `files: { runsDir: join(repoRoot, "runs"), reportsDir: join(repoRoot, "reports"), verifyScript: join(repoRoot, "scripts", "verify-run.mjs") }` and `target: cfg.target`.
