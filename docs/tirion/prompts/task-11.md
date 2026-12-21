Implement the night loop CLI: Task 11 of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md, EXTENDED with the Phase 2 safety limits below. This prompt is self-contained; read the plan's "Global Constraints" only. Write failing tests first, implement, make them pass. Do not commit.

Environment (set up by Claude Code; do not redo): everything is installed (tsx is in @moonlighter/crew devDependencies). NEVER run pnpm install/add, docker, network or inline-code commands (node -e, python -c), and do not browse node_modules. Your sandbox cannot reach Postgres or the network: unit-test with fakes; Claude Code runs the live parts. Test temp dirs go under apps/crew/.test-tmp/.

Existing modules you wire together (read their exports; do not change their behaviour): @moonlighter/shared (loadConfig, Config), @moonlighter/db (createDb, migrate, startNight, enqueueIssues, nextQueued, inProgress, updateItem, recordEvent, knownKeys, activeFiles, Db, WorkItem, nights table), apps/crew/src/core/logger.ts (createLogger), integrations/{sonar,github,git,tirion,model}.ts, core/guards.ts (runTests), agents/scout.ts (scout), workflows/{tools,runner}.ts (FixDeps, createDbStore, resumeOrRun).

Files:
- apps/crew/src/night.ts and night.test.ts
- apps/crew/src/main.ts (CLI entry; no tests needed beyond argument parsing)
- root package.json: add the script "crew": "tsx apps/crew/src/main.ts" (edit only the scripts block; tsx is resolvable from the root via pnpm). main.ts loads the env file itself.

night.ts:
- `export interface NightOptions { maxItems: number; hours: number; stopFile: string; budgetUsd: number; maxPrsPerHour: number; heartbeatMs: number; rescoutMs: number; now?: () => number; sleep?: (ms: number) => Promise<void>; }`
- `export interface NightDeps { db: Db; cfg: Config; log: Logger; nightId: string; sonar: SonarClient; github: GitHubClient; fixDeps: FixDeps; scoutFn?: typeof scout; resumeOrRunFn?: typeof resumeOrRun; }`
- `export interface NightSummary { nightId: string; merged: number; parked: number; failed: number; requeued: number; costUsd: number; debtBefore: number; debtAfter: number; stoppedBy: "done" | "stop_file" | "budget" | "time" | "max_items"; }`
- `runNight(deps, opts): Promise<NightSummary>`, in this order:
  1. record event "night.started"; debtBefore = sonar.debtMinutes() (on error log and use -1).
  2. resume every inProgress(db) item with resumeOrRun BEFORE scouting (test: call order).
  3. scout once, then loop until a stop condition: take nextQueued(db); if none, wait (sleep heartbeat) and re-scout every rescoutMs; else run resumeOrRun(item, fixDeps) and tally by the item's final status read back from the db (merged / parked / failed / queued = requeued). If the workflow result status is not "succeeded" or the item is still "in_progress" afterwards, set it to "failed" with parkReason "workflow <status>" so it never stays in_progress. A thrown error from one item is caught, logged, the item set to status "failed" with parkReason = error message (first 300 chars), and the loop continues.
  4. Stop conditions, checked before each item and on every heartbeat: STOP file exists (fs.existsSync(stopFile)) -> "stop_file"; spend >= budgetUsd -> "budget"; elapsed >= hours -> "time"; processed items >= maxItems -> "max_items". Spend = sum of `data.costUsd` of events with kind "tirion.finished" for this night: add a `nightSpendUsd(db, nightId)` query to packages/db/src/queries.ts (+ export) — Claude Code runs the db tests.
  5. PR rate limit: before running an item, if items that reached open_pr in the last hour >= maxPrsPerHour, sleep until the oldest drops out (use events "pr.opened" timestamps kept in memory).
  6. Heartbeat: every heartbeatMs while idle or waiting, log info "heartbeat" with { queued, merged, parked, costUsd, elapsedMin } and record event "heartbeat".
  7. After each merged item: run `git fetch origin <base>` in cfg.target.repoPath (use execFile git), record event "item.merged" with { issueKey, prNumber }.
  8. At the end: debtAfter = sonar.debtMinutes(); update the nights row (status "finished", or "stopped" for stop_file/budget; endedAt now); record "night.finished" with the summary; return it.
- To feed spend: wrap fixDeps.runTirion so every call records event "tirion.finished" with { issueKey (from the prompt file name), status, costUsd, inputTokens, outputTokens } and returns the result unchanged. Also record "pr.opened" by wrapping fixDeps.github.openPr. Do this inside runNight (wrap a copy of fixDeps).
- night.test.ts (all fakes, fake clock via now/sleep): "resumes in-progress before scouting"; "stops on STOP file"; "stops when budget reached"; "stops after hours"; "an item that throws is marked failed and the loop continues"; "re-scouts when the queue is empty". Fake the db functions by injecting them: give NightDeps an optional `q?: Partial<NightQueries>` (an exported interface listing exactly the query functions runNight uses) that overrides the real ones.

main.ts:
- Loads env with `process.loadEnvFile(path)` from the file named by the MOONLIGHTER_ENV env var, defaulting to ".env" in the current directory, only if the file exists (never hard-code a home path).
- Reads moonlighter.config.yaml (repo root), loadConfig, createDb(cfg.secrets.databaseUrl), migrate, createLogger({ nightId, runsDir: "runs" }).
- Commands: `run [--max-items N] [--hours H] [--budget USD]` (defaults: max-items 50, hours 7, budget 10, maxPrsPerHour 4, heartbeat 5 min, rescout 30 min, stopFile "STOP" in repo root); `resume` (= run with max-items 0 after resuming in-progress items); `scout --dry-run` (prints the selected candidates as a table and writes nothing: call searchIssues + selectCandidates directly, no enqueue).
- Builds real deps: createSonar(cfg), createGitHub(cfg), real git functions, runTirion, runTests, createDbStore(db), createModelProvider(cfg), promptDir "runs/prompts".
- Prints the NightSummary as JSON at the end; exit code 0. On SIGINT/SIGTERM: log "shutdown", record event "night.interrupted", end the pool, exit 130 (checkpoints are already saved write-through).

Run `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` until all pass, in this one turn. Do not stop to announce next steps; do not skip tests. Reply with the files changed and the final output.
