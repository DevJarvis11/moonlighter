Final fixes in apps/crew/src/workflows/fix-issue.test.ts only (test bugs; the workflow code is correct). Do not edit other files, do not re-read the plan, no pnpm install/network/inline-code commands. Do not commit.

Claude Code's run, 2 failures + 1 lint error:
1. "verify failure parks": the fake tirion does `appendFile(join(wt, ".github/x.yml"))` but `.github/` does not exist in the worktree, so it throws ENOENT and the fix step fails. Create the directory first: `await mkdir(join(wt, ".github"), { recursive: true })`.
2. "resume from a mid-run checkpoint skips completed steps": the test finds the checkpoint whose completedNodeIds include "open_pr" but leaves later checkpoints in the store, so latestCheckpoint returns the "finished" one and resumeOrRun (correctly) does not resume. Add a method `truncateAfter(workItemId: number, keep: StoredCheckpoint)` to InMemoryStore that drops every checkpoint saved after `keep`, and call it with openPrCp before resuming (this simulates a SIGKILL right after open_pr, as in .prompts/harness-reference.ts).
3. Lint: `REPO_ROOT` is unused (line ~19): remove it.

Run `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` until all pass. Reply with the final output.
