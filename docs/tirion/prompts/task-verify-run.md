Add a small, dependency-free verifier that lets hackathon judges check a night run log themselves.

Create scripts/verify-run.mjs (plain Node ESM, only node: built-ins, no imports from the workspace) and a root package.json script:
  "verify:run": "node scripts/verify-run.mjs"
Usage: `pnpm verify:run runs/<nightId>.jsonl [--repo DevJarvis11/streamlink]`

Behaviour:
1. Read the JSONL file line by line. Skip lines that are not valid JSON but count them as "malformed". Each line has `time` (ISO-8601 string, or epoch milliseconds in older logs: accept both), `msg`, optional `event`, optional `nightId`.
2. Print a plain-text report:
   - night id(s) seen
   - first and last timestamp (ISO, UTC) and the total span as `Xh Ym`
   - number of lines, number of `heartbeat` lines, malformed count
   - the largest gap between consecutive lines and where it happened
   - counts of these events: night.started, night.continued, night.finished, pr.opened, item.merged, item.parked, item.failed, item.requeued
   - last heartbeat's costUsd / merged / parked if present (heartbeat payload may be at top level or under `data`)
3. Checks, each printed as PASS or FAIL with one line of reason:
   - SPAN: span >= 6h
   - CONTINUOUS: largest gap <= 15 minutes (heartbeats are every 5 minutes)
   - STARTED: at least one night.started or night.continued event
   - SINGLE_NIGHT: exactly one distinct nightId (skip this check, printing SKIP, if no line has nightId)
4. If `--repo owner/name` is given, call the public GitHub REST API with global fetch (no auth; add `Authorization: Bearer $GH_TOKEN` only if that env var is set) GET /repos/{repo}/pulls?state=all&per_page=100, and list PRs whose created_at falls inside the log's span: number, title, created_at, merged_at. Network errors must print a warning, never crash.
5. Exit code 0 if SPAN, CONTINUOUS and STARTED pass, else 1.

Put the pure parts (parse lines, compute span/gaps/counts, evaluate checks) in exported functions in the same file, guarded so the CLI only runs when the file is executed directly (compare import.meta.url with pathToFileURL(process.argv[1]).href). Add scripts/verify-run.test.mjs using vitest (`import { describe, it, expect } from "vitest"`) covering: ISO and epoch time parsing, span and largest gap on a 3-line fixture, a 6h10m log with 5-minute heartbeats passing all checks, a log with a 40-minute gap failing CONTINUOUS, malformed lines counted. Do NOT change vitest.workspace.ts. Instead add scripts/vitest.config.mjs (test.include: ["scripts/**/*.test.mjs"], root set to the repo root) and a root package.json script "test:scripts": "vitest run --config scripts/vitest.config.mjs". Note vitest is already a root devDependency via the workspace; do not add dependencies.

Do not touch .env files, lockfiles, CI config, or any file under apps/ or packages/.
