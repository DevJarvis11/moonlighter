Tiny fix in apps/crew/src/workflows/fix-issue.test.ts only. Do not edit other files, do not re-read the plan, no pnpm install/network/inline-code commands. Do not commit.

Claude Code's run: every workflow test fails in the `fix` step with `ENOENT ... wt/K1/src/a.py`. Cause: beforeEach commits src/a.py in the clone but never pushes it, so `origin/<base>` (where the worktree is created from) does not contain src/a.py.

Fix in beforeEach, right after `git commit -qm init`: push that commit to the bare origin's base branch: `await g(cloneDir, "push", "-q", "origin", "HEAD:refs/heads/main")`, and make sure the test config uses `baseBranch: "main"`. Nothing else.

Then run `pnpm --filter @moonlighter/crew test` and `pnpm -w lint && pnpm -w typecheck`. If a test still fails, read its assertion message and fix the TEST expectation only if the code behaviour matches the verified results in .prompts/harness-reference.ts. Reply with the final output.
