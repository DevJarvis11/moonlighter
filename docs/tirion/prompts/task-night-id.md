One fix in packages/db/src/queries.ts and packages/db/src/queries.test.ts. No commands except the final check (no cat -A, command substitution or inline interpreters); do not commit.
Keyless demo run: `resume` finishes its night, then `run` starts within the same minute and `startNight` crashes: `duplicate key value violates unique constraint "nights_pkey"` for id 2026-12-21-1213 (ids are YYYY-MM-DD-HHmm).
Fix startNight: insert with `.onConflictDoNothing().returning()`; if nothing was inserted, retry with suffixes `-2`, `-3`, ... (up to 20 tries) and return the id actually inserted.
Test (Claude Code runs it against Postgres; it must typecheck): "two nights started in the same minute get distinct ids" — call startNight twice (mock the clock only if the existing tests already do; otherwise just call it twice quickly) and expect the second id to equal the first plus "-2".
Then run `pnpm -w lint && pnpm -w typecheck` and reply with the output.
