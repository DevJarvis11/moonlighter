Follow-up to the approval-only change. `pnpm --filter @moonlighter/crew typecheck` fails with 17 errors and 3 tests in src/workflows/fix-issue.test.ts fail ("happy path merges and records", "resume from a mid-run checkpoint skips completed steps", "creates promptDir if it does not exist") because test fixtures build a Config whose `rules` lacks the new `approvalOnly` field, so `cfg.rules.approvalOnly.includes` throws.

Fix ONLY test files:
- Add `approvalOnly: []` to every hand-built config `rules` object in apps/crew test files (for example src/agents/scout.test.ts, src/core/budget.test.ts, src/core/postmerge.test.ts, src/workflows/fix-issue.test.ts and any others typecheck reports).
- In src/dashboard/state.test.ts fix the two DashboardRows fixture type errors (lines ~69 and ~97) so they match the DashboardRows type exactly; do not change state.ts.
Do not change any non-test source file. Then run `pnpm --filter @moonlighter/crew typecheck` if your sandbox allows and make it pass.
