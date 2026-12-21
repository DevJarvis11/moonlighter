Finish the keyless demo (Phase 2 part B). Read .prompts/task-p2b.md for the full spec (it is the task you were doing; this is the continuation). Edit only apps/crew/src/demo.ts, apps/crew/src/demo.test.ts, scripts/pull-the-plug.sh, and the --demo wiring in apps/crew/src/main.ts. No pnpm install/network/inline-code commands, do not browse node_modules. Do not commit.

Current state (Claude Code ran the checks): `apps/crew/src/demo.ts(156,8): error TS1005: ')' expected` (lint: Parsing error at 156:7) — the file does not parse, so main.ts (which imports it) cannot start at all. The cause (found by Claude Code): in createDemoSonar, `searchIssues` returns `Promise.resolve([` but line 156 closes with `];` — change it to `]);`. Then make demo.test.ts pass, then `bash -n scripts/pull-the-plug.sh`.
Note: the other night-loop fixes (absolute promptDir, failed items) were just made by another run; keep them.

Run `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` until all pass. Reply with the final output.

Do NOT use `cat -A`, command substitution or inline interpreters (they are denied and end your run); use your read/patch tools.
