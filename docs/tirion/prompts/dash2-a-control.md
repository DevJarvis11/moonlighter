# Mission Control v2, part A: run controls, history and richer live state

Work only in these files (create the new ones):
- apps/crew/src/dashboard/control.ts (new) + control.test.ts (new)
- apps/crew/src/dashboard/history.ts (new) + history.test.ts (new)
- apps/crew/src/dashboard/state.ts + state.test.ts
- apps/crew/src/dashboard/server.ts + server.test.ts
- packages/db/src/queries.ts + packages/db/src/queries.test.ts (add one function and its test)
- apps/crew/src/main.ts (only the `dashboard` command block)
Do NOT touch page.ts or page.test.ts (another task rewrites the page). Do not touch .env files, lockfiles, CI config, night.ts or the workflow code. Add no dependencies.

Your sandbox has no database: write the db test, but you cannot run it. Run the crew tests with
`pnpm --filter @moonlighter/crew exec vitest run src/dashboard` and typecheck with `pnpm -w typecheck`.

## 1. state.ts (extend, keep every existing field and behaviour)
- `DashboardState.night` gains `lastActivityAt: Date | null` = the `at` of the newest event of the night (any kind, heartbeats included).
- `DashboardState.now` gains `phase: string` (the raw checkpoint phase, e.g. "gate") and `stepIndex: number`, the index of the phase in
  `["prepare","fix","verify","review","open_pr","gate","merge"]` (-1 if unknown).
- Timeline gains these texts (heartbeats stay out of the timeline):
  - `night.continued` -> "Night resumed after a restart"
  - `item.parked` -> "Parked <file>: <reason>" (reason from data.reason; if the reason starts with "awaiting approval", text is "Ready for your approval: PR #<prNumber>")
  - `item.requeued` -> "Quality gate failed on <file>, retrying"
  - `item.failed` -> "Failed <file>: <reason>"
  - `debt.measured` -> "Debt measured: <debt> minutes"
  Look the file up from the work item (data.issueKey or event.workItemId, whichever the event has); if not found use the issue key.
- Note: dashboardRows returns events newest first (ORDER BY id DESC). Make sure "first debt.measured" means the OLDEST one and the
  timeline is newest first. Add tests for both orders.

## 2. history.ts (new, pure)
```ts
export interface HistoryRows {
  nights: Array<{ id: string; startedAt: Date; endedAt: Date | null; status: string }>; // newest first
  summaries: Array<{ nightId: string; data: unknown }>; // night.finished event data
  items: Array<{ issueKey: string; rule: string; file: string; status: string; prNumber: number | null; parkReason: string | null; effortMin: number; nightId: string; updatedAt: Date }>;
}
export interface DashboardHistory {
  totals: { nights: number; merged: number; awaitingApproval: number; parked: number; debtReducedMin: number; costUsd: number };
  nights: Array<{ id: string; status: string; startedAt: Date; endedAt: Date | null; durationMin: number | null;
                  merged: number; parked: number; failed: number; costUsd: number | null;
                  debtBefore: number | null; debtAfter: number | null; stoppedBy: string | null }>;
  prs: Array<{ number: number; url: string; issueKey: string; file: string; rule: string; status: string; awaitingApproval: boolean; nightId: string }>;
  queued: Array<{ issueKey: string; rule: string; file: string; effortMin: number }>;
}
export function buildHistory(rows: HistoryRows, cfg: { target: { owner: string; repo: string } }): DashboardHistory
```
- Per night: merged/parked/failed/costUsd/debtBefore/debtAfter/stoppedBy come from that night's summary (fields merged, parked, failed, costUsd, debtBefore, debtAfter, stoppedBy; a debtAfter < 0 means unknown -> null). A night without a summary (running or crashed) counts merged/parked/failed from items with that nightId and has costUsd/debt/stoppedBy null.
- durationMin = round((endedAt - startedAt) / 60000), null when endedAt is null.
- totals.debtReducedMin = sum over nights with both debts of max(0, before - after). totals.costUsd sums known costs.
  totals.merged / parked / awaitingApproval are counted from items (parked whose parkReason starts with "awaiting approval" count as awaitingApproval, not parked).
- prs: items with a prNumber, newest updatedAt first, url `https://github.com/<owner>/<repo>/pull/<n>`.
- queued: items with status "queued", smallest effort first.

## 3. queries.ts: `historyRows(db): Promise<HistoryRows>`
nights: latest 30 by startedAt desc; summaries: `night.finished` events of those nights; items: work_items (all columns needed above), at most 200, by updatedAt desc. Add a db test that inserts two nights, a summary event and items and checks the shape.

## 4. control.ts (new): start, stop and pull the plug, safely
```ts
export type RunState = "idle" | "running" | "stopping" | "interrupted";
export interface RunStatus { state: RunState; pid: number | null; stopFilePresent: boolean;
  canStart: boolean; canStop: boolean; canPullPlug: boolean; startLabel: "Start night" | "Resume night"; defaults: { hours: number; budgetUsd: number } }
export interface ControlDeps {
  repoRoot: string; stopFile: string; pidFile: string; consoleDir: string;   // consoleDir = <repoRoot>/runs
  defaults: { hours: number; budgetUsd: number };
  spawnRun: (args: string[], logPath: string) => { pid: number };          // default implementation below
  isPidAlive: (pid: number) => boolean;                                    // default: process.kill(pid, 0) in try/catch
  readCmdline: (pid: number) => string | null;                             // default: /proc/<pid>/cmdline with \0 -> " ", null on error
  killGroup: (pid: number) => void;                                        // default: process.kill(-pid, "SIGKILL")
  now: () => Date;
}
export function createRunController(deps: ControlDeps): {
  status(latest: { nightStatus: string | null; lastActivityAt: Date | null }): RunStatus;
  start(input: unknown, latest: { nightStatus: string | null; lastActivityAt: Date | null }): { ok: true; pid: number; logPath: string };
  stop(latest: ...): { ok: true };
  pullPlug(): { ok: true; pid: number };
}
export class ControlError extends Error { constructor(public status: 400 | 409, message: string) }
export function defaultControlDeps(repoRoot: string, defaults: {hours:number; budgetUsd:number}): ControlDeps
```
Rules:
- The pid file holds the pid of a run this dashboard started. A pid is "ours and alive" only when isPidAlive(pid) AND readCmdline(pid) contains "crew" and " run". A stale pid file is deleted.
- state: running if ours-and-alive, or if nightStatus === "running" and lastActivityAt is within 20 minutes of now. stopping = running and the STOP file exists. interrupted = nightStatus === "running" but not running (crashed or killed). Otherwise idle.
- canStart = state is idle or interrupted; startLabel = "Resume night" when interrupted. canStop = state is running. canPullPlug = running and the pid is ours-and-alive.
- start(input): input must be `{ hours, budgetUsd }`; hours an integer 1..12, budgetUsd a number 0.5..20, else ControlError(400, plain message). If not canStart -> ControlError(409, "A night is already running."). Delete the STOP file if present. logPath = `<consoleDir>/console-<YYYYMMDD-HHmmss>.log` (local time from now()). Call spawnRun(["crew","run","--hours",String(h),"--budget",String(b)], logPath); write the pid to pidFile (mkdir -p its folder).
- Default spawnRun: `spawn("pnpm", args, { cwd: repoRoot, detached: true, stdio: ["ignore", fd, fd], env: process.env })` where fd = openSync(logPath, "a"); call child.unref(); close fd in the parent after spawn.
- stop(): if not canStop -> ControlError(409, "No night is running."). Write the STOP file with `requested from Mission Control at <ISO time>\n`. The crew stops on its own before the next issue (graceful).
- pullPlug(): only when the pid file pid is ours-and-alive, else ControlError(409, "Only a night started from Mission Control can be stopped this way. In a terminal, use kill -9."). killGroup(pid), delete the pid file.
Tests use fakes for every dep and a temp folder under `.test-tmp/` (create and remove it in the test). Cover: each state, validation errors, 409s, STOP file deleted on start and written on stop, stale pid file removed, cmdline mismatch is not ours, kill only ours.

## 5. server.ts
`createDashboardServer(options)` gains optional `getHistory?: () => Promise<unknown>` and `control?: { status(): Promise<unknown>; start(body: unknown): Promise<unknown>; stop(): Promise<unknown>; pullPlug(): Promise<unknown> }` and `port?: number`. Keep every existing route as it is.
- GET /api/history -> 200 JSON of getHistory(), 500 `{error}` on failure, 404 when not configured.
- GET /api/control -> 200 JSON of control.status().
- The SSE payload of /api/stream becomes `{ live: <state>, control: <status or null> }`; /api/state stays the plain state.
- POST /api/run/start (JSON body, max 2 KB, else 413), POST /api/run/stop, POST /api/run/kill.
  Every POST must carry header `x-mission-control: 1`, and if an Origin header is present it must be exactly `http://127.0.0.1:<port>` or `http://localhost:<port>`; otherwise 403 `{error:"Forbidden"}`. Bad JSON -> 400. A ControlError maps to its status with `{error: message}`; success -> 200 `{ok:true, ...}`. Any other method on these paths -> 405.
- Add server tests for: history route, 403 without the header, 403 on a foreign Origin, 200 start/stop/kill calling the fake control, 409 passthrough, 413, 405, and that the stream payload has `live` and `control`.

## 6. main.ts `dashboard` command
Build the controller with `defaultControlDeps(repoRoot, { hours: 7, budgetUsd: 6 })`, stopFile = join(repoRoot, "STOP") (same path the run command uses), pidFile = join(repoRoot, ".moonlighter", "crew.pid"). `latest` comes from dashboardRows (night status and the newest event's `at`). Wire getHistory via historyRows + buildHistory. Pass port. Print `Mission Control on http://127.0.0.1:<port>`.

Finish with: `pnpm -w lint --force`, `pnpm -w typecheck --force`, and the crew dashboard tests passing.
