Fix the 2 failing demo tests. Edit only apps/crew/src/demo.ts and apps/crew/src/demo.test.ts. No pnpm install/network commands, no `cat -A`, no command substitution, no inline interpreters (they are denied and end your run); do not browse node_modules. Do not commit.

Claude Code's run of `npx vitest run src/demo.test.ts` (in apps/crew):
1. "openPr is idempotent": `ENOENT ... apps/crew/.test-demo/.demo/github.json`. createDemoGitHub must create the state file's directory (mkdir recursive on dirname(stateFile)) before the first write, and treat a missing file as `{ next: 1, prs: [] }`.
2. "mergePr merges and fast-forwards origin main": `git push -u origin main` -> `error: src refspec main does not match any`. In seedDemoRepo, create the repo on main from the start (`git init -q -b main`), set a local identity (`git config user.email demo@moonlighter.local`, `git config user.name "Moonlighter demo"`) BEFORE the commit, initialise the bare origin with `git init -q --bare -b main`, and push with `git push -q -u origin main`. Make seedDemoRepo a no-op if `.demo/target/.git` already exists.
3. Tests must use a fresh temp dir under apps/crew/.test-tmp (mkdtemp; already gitignored), not apps/crew/.test-demo; remove it in afterEach.

Run `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` until all pass. Reply with the final output.
