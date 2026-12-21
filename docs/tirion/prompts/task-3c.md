Finish Task 3 (Database) of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md. Two database tests fail. IMPORTANT: your shell sandbox has no network, so it cannot reach Postgres and you CANNOT run the database tests (`pnpm -w test` / `pnpm --filter @moonlighter/db test`); do not try. Claude Code runs them outside the sandbox. You may run only `pnpm -w lint` and `pnpm -w typecheck`. Do NOT run pnpm install/add, docker, network or inline-code commands, do not read node_modules, do not edit docker-compose.yml or any .env* file. Do not commit.

Real failures (run by Claude Code against Postgres):
1. `startNight > inserts a night with running status`: got "2026-12-18-16-18", expected /^\d{4}-\d{2}-\d{2}-\d{4}$/. The id format is `YYYY-MM-DD-HHmm`: hour and minute are joined with NO dash (e.g. "2026-12-18-1618"). Fix packages/db/src/queries.ts startNight.
2. `latestCheckpoint > returns the newest`: the test reads `latest.checkpoint.superstep`, but the saved checkpoint objects are `{ state: "a" }` / `{ state: "b" }`. Fix the TEST (packages/db/src/queries.test.ts): assert `expect(latest.checkpoint).toEqual({ state: "b" })`. Do not change saveCheckpoint/latestCheckpoint.

Then run `pnpm -w lint && pnpm -w typecheck` until both pass. Work autonomously in this one turn and reply with the files changed and the final output of the two commands.
