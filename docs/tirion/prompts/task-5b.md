Finish Task 5 (Git and GitHub) of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md. Edit only apps/crew/src/integrations/{git,github,http}.ts and their tests. Do NOT run pnpm install/add, docker, network or inline-code commands, and do not read node_modules. Do not commit. Your sandbox cannot write outside the repo, so test temp dirs must live inside it.

Failures found by Claude Code (all 10 git tests fail with `spawn git ENOENT`, plus lint errors):
1. git.test.ts: never hard-code an absolute path. Use `const TEST_ROOT = fileURLToPath(new URL("../../.test-tmp/", import.meta.url))` (that is apps/crew/.test-tmp/, already gitignored); create a unique subdir per test with `mkdtemp(join(TEST_ROOT, "git-"))` after `mkdir(TEST_ROOT, { recursive: true })`.
2. `spawn git ENOENT` means the `cwd` directory does not exist: `mkdir(cloneDir)` before `git init`. Use `git init -b master` for the clone and `git init --bare -b master` for origin so the base branch is `master` regardless of the user's git config.
3. Lint `restrict-template-expressions`: wrap numbers in `String(n)` inside template literals.
4. Lint `require-await` in test fakes: make fake methods non-async and return `Promise.resolve(...)`, e.g. `text: () => Promise.resolve(body)`.

Then run `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` and fix failures without loosening strict mode or lint rules. Work autonomously in this one turn; do not stop to announce next steps; end your turn only when all three pass or you hit a blocker you cannot resolve (then name it). Reply with the files changed and the final output of the three commands.
