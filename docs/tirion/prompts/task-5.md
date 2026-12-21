Implement Task 5 (Git and GitHub) of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md exactly.
Read "Global Constraints" and "Review Focus" first; they apply to this task.
Follow the steps in order: write the failing tests, run them and see them fail, implement, run them and see them pass.
Use exactly the file paths, names and signatures in the task's Interfaces block (it includes `headSha`). Do not commit.

Environment facts (set up by Claude Code; do not redo):
- No new dependencies are needed. NEVER run pnpm install/add, docker, network or inline-code commands (node -e, python -c), and do not read node_modules. Your sandbox has no network; tests must not touch the network.
- You MAY run git in temporary directories created by the tests (os.tmpdir()). Git tests: create a bare repo as `origin` and a clone with a first commit on `master`, set `user.name`/`user.email` with `git config` in the temp repos (never global config), and delete the temp dirs in afterEach.

Implementation requirements (security and correctness; each must be covered by code, and by a test where marked):
- git.ts runs git only via `execFile` (promisified) with an args array; never `exec`, never a shell string.
- pushBranch: refuse (throw) unless `branch.startsWith("night/")` [test: refuses `master` and `main`]. The token must never appear in argv or the remote URL: pass the auth header and disable credential helpers through environment variables, not `-c` arguments:
  `GIT_CONFIG_COUNT=2`, `GIT_CONFIG_KEY_0=http.https://github.com/.extraheader`, `GIT_CONFIG_VALUE_0=AUTHORIZATION: basic <base64("x-access-token:" + ghToken)>`, `GIT_CONFIG_KEY_1=credential.helper`, `GIT_CONFIG_VALUE_1=` (empty), plus `GIT_TERMINAL_PROMPT=0`. Push with `git push origin HEAD:refs/heads/<branch>`. Error messages must not contain the token [test: a failing push to a nonexistent remote path rejects, and the error text does not contain the token string].
- ensureWorktree: worktree path = `<worktreeRoot>/<issueKey>`; branch `night/<issueKey>`. If the path already is a worktree, reuse it; else if the branch exists, `git worktree add <path> <branch>`; else `git fetch origin <base>` then `git worktree add -b <branch> <path> origin/<base>` [test: calling it twice returns the same path and does not throw].
- commitAll: `git add -A`, return null when `git status --porcelain` is empty [test], else commit and return the sha.
- diffSummary: diff of the worktree against `origin/<base>`... use the merge base with the branch's upstream start: `git diff --numstat` and `git diff` against `HEAD` for uncommitted changes (the Fixer calls it before committing). Sum added/removed from numstat.
- github.ts: REST base `https://api.github.com`, headers `Authorization: Bearer <ghToken>`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28`. Owner/repo from `cfg.target.owner`/`cfg.target.repo`. Add a `requestJson(method, url, headers, body, fetchImpl)` helper to http.ts (same FetchLike type, sharedAgent dispatcher, 30 s timeout, HttpError on non-2xx).
  - findPr(branch): `GET /repos/{owner}/{repo}/pulls?head={owner}:{branch}&state=all`; first result or null; `merged` = `merged_at !== null`.
  - openPr: findPr first; if a PR exists (any state) return its number [test: no POST when one exists], else `POST /pulls` with `head: branch`, `base: cfg.target.baseBranch`.
  - mergePr(number, sha): first `GET /pulls/{number}`; if `merged` is true return "already_merged" [test]; else `PUT /pulls/{number}/merge` with `{ merge_method: "squash", sha }`; 200 -> "merged"; 405 or 409 -> "conflict" [test both]; 422 -> "not_mergeable"; other errors rethrow.
  - addLabels: `POST /issues/{number}/labels` with `{ labels }`.
  - openPrFiles: `GET /pulls?state=open&per_page=100`, keep PRs whose `head.ref` starts with `night/`, then `GET /pulls/{n}/files?per_page=100`, return the set of `filename`s.

Commands you may run: pnpm -w lint, pnpm -w typecheck, pnpm --filter @moonlighter/crew test, and git (only inside test temp dirs, via the tests).
Work autonomously through every step in this one turn. Do not stop to announce what you will do next; end your turn only when `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` all pass, or when you hit a blocker you cannot resolve (then say exactly what blocked you).
Reply with the files changed and the final output of the three commands.
