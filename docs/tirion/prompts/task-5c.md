Review fixes for Task 5 (Git and GitHub) of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md. Edit only apps/crew/src/integrations/{git,github,http}.ts and their tests. Do NOT run pnpm install/add, docker, network or inline-code commands, and do not read node_modules. Do not commit. Test temp dirs stay under apps/crew/.test-tmp/.

git.ts:
1. pushBranch passes an env WITHOUT PATH/HOME, which breaks real pushes. Use `{ ...process.env, GIT_CONFIG_COUNT: ..., ... }`. Keep the token out of argv.
2. diffSummary ignores untracked (new) files, so the size guard could be bypassed. Run `git add -A` first, then use `git diff --cached --numstat` and `git diff --cached` for the patch. Binary files show "-" in numstat: count them as files, 0 lines. Add a test: a new untracked file appears in `files` and its lines count in `added`.
3. ensureWorktree matches `git worktree list` output by substring (KEY1 matches KEY10). Use `git worktree list --porcelain` and compare each `worktree <path>` line EXACTLY with the resolved path. Add a test: with a worktree for "KEY10", ensureWorktree for "KEY1" creates a separate worktree.

github.ts / http.ts:
4. `createGitHub(cfg, fetchImpl?)`: the fetch parameter is optional and defaults to the http.ts default (undici fetch with sharedAgent).
5. Do not use `this` inside the returned object: define findPr as a local function and call it from openPr.
6. URL-encode query values: `head=${encodeURIComponent(`${owner}:${branch}`)}`.
7. requestJson: when a body is sent, add header `Content-Type: application/json`; when the response status is 204, return null instead of calling json(). Add `body?: string` to the FetchLike init type.
8. mergePr: check `err instanceof HttpError` before reading `status`; otherwise rethrow.

Then run `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` and fix failures without loosening strict mode or lint rules. Work autonomously in this one turn; do not stop to announce next steps; end your turn only when all three pass or you hit a blocker you cannot resolve (then name it). Reply with the files changed and the final output of the three commands.
