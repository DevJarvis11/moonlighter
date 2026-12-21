Fix apps/crew/src/workflows/fix-issue.test.ts only (Task 10 tests). Do NOT edit any other file. Do NOT run pnpm install/add, network or inline-code commands; do not browse node_modules; do not re-read the plan. Do not commit.

Claude Code ran the tests: all 6 fail because the test replaces git with its own fake whose `ensureWorktree` always runs `git worktree add -b`, so the second call (in the `fix` step) fails: "fatal: a branch named 'night/K1' already exists". The real ensureWorktree is idempotent.

Fix, following .prompts/harness-reference.ts exactly (it passes):
1. In beforeEach, create a bare origin and push to it: `git init -q --bare -b master <tempDir>/origin.git`; the clone uses `-b master`, `git remote add origin <origin>`, `git push -q origin master`. Use baseBranch "master" in the test config.
2. In deps, use the REAL git module: `import * as git from "../integrations/git.js"` and pass `git` (it has ensureWorktree, headSha, commitAll, pushBranch, headMessage, diffAgainstBase). Do not fake git. pushBranch pushes to the local bare origin; that works offline. The worktree needs a git identity for commits: set `user.email`/`user.name` with `git config` in the clone repo in beforeEach (worktrees share the repo config).
3. `runItem`/`resumeOrRun` return the WORKFLOW status ("succeeded"), not the item status. Assert `result.status === "succeeded"` and check the item's status ("merged", "parked", "queued") from the in-memory store.
4. Remove every debug `console.log` from the test file.

Run `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` until all pass, in this one turn. Do not skip or delete tests. Reply with the final output.
