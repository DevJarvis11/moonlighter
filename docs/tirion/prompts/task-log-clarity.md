Small change to make the night run log (runs/<nightId>.jsonl) self-explanatory for hackathon judges. Touch only the files named below plus their existing test files.

1. apps/crew/src/core/logger.ts, createLogger:
   - Add `timestamp: pino.stdTimeFunctions.isoTime` to the pino options, so every line has `"time":"2026-12-21T17:30:00.000Z"` instead of epoch milliseconds.
   - Add `base: { nightId }` so every line carries the night id (this drops pid/hostname, which is intended).
   - Keep the redact list and the stdout + file multistream exactly as they are.
   - Update/add a unit test in the logger's existing test file that writes one line to a temp runsDir and asserts: `time` is an ISO-8601 string, `nightId` equals the given id, `pid` and `hostname` are absent, and a field named `token` is still "[Redacted]".

2. apps/crew/src/night.ts, the `recordEvent` helper (around line 311): after the existing `queries.recordEvent(...)` call, also write the event to the run log: `log.info({ event: kind, workItemId: workItemId ?? undefined, data }, kind)`. That puts night.started / night.continued / night.finished, debt.measured, pr.opened, item.merged / item.parked / item.failed / item.requeued and heartbeat into runs/*.jsonl, not only into Postgres.
   - Remove the now-duplicate `log.info(heartbeatData, "heartbeat")` calls next to `recordEvent("heartbeat", heartbeatData)` so each heartbeat appears once.
   - If night.ts tests assert on log calls, update them to match. Do not change any other behavior.

Do not touch .env files, package.json, lockfiles, or CI config. When done, run `pnpm --filter @moonlighter/crew lint` and the logger unit test if your sandbox allows; database tests will be run by the reviewer.
