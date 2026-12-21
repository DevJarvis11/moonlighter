Implement Task 7 (Scout) AND Task 8 (Verify guard) of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md exactly.
Read "Global Constraints" and "Review Focus" first; they apply. For each task: write the failing tests, run them and see them fail, implement, run them and see them pass.
Use exactly the file paths, names, signatures and reason strings in the tasks' Interfaces blocks. Do not commit.

Environment facts (set up by Claude Code; do not redo):
- No new dependencies. Globs: `import { matchesGlob } from "node:path"` (verified by Claude Code on this Node for every pattern in moonlighter.config.yaml). NEVER run pnpm install/add, docker, network or inline-code commands (node -e, python -c), and do not read node_modules.
- Your sandbox has no network and cannot reach Postgres: you CANNOT run the @moonlighter/db tests. Add `knownKeys` and `activeFiles` to packages/db/src/queries.ts (export them from packages/db/src/index.ts) with tests in queries.test.ts in the existing style; Claude Code runs those tests outside the sandbox.
- Test temp dirs (for runTests) go under apps/crew/.test-tmp/ (gitignored); clean up after.

Task 7 notes:
- `selectCandidates` is pure; the tests named in the plan cover it. Severity order BLOCKER > CRITICAL > MAJOR > MINOR > INFO; unknown severities sort last.
- `scout(deps)`: `issues = await sonar.searchIssues()`; `open = await github.openPrFiles()` united with `await activeFiles(db)`; `known = await knownKeys(db)`; select; `queued = await enqueueIssues(db, nightId, selected)`; log one info line `{ found, eligible: selected.length, queued }`; return `{ found: issues.length, queued }`. Type deps with the real client interfaces (`SonarClient` from ../integrations/sonar.js, `GitHubClient` from ../integrations/github.js, the drizzle db type used in @moonlighter/db, `Config`, and a pino `Logger`). Test `scout` with plain fake objects for sonar/github and vi.mock or injected functions for the db calls; no real DB in crew tests.

Task 8 notes:
- `checkDiff`: `limits` is `cfg.limits` (maxFilesPerPr, maxLinesPerPr, forbiddenPaths). Lines = added + removed. Suppression check looks ONLY at added lines of the patch (lines starting with "+" but not "+++"). `"target file not changed"` when targetFile is not in files. Collect ALL applicable reasons; ok = reasons.length === 0.
- `runTests(wt, testCommand, timeoutMs)`: `execFile(testCommand[0], testCommand.slice(1), { cwd: wt, timeout: timeoutMs, maxBuffer: 20 MB })`, never a shell, never throws; `passed` = exit code 0; `tail` = last 40 lines of stdout+stderr. Test with `["git", "--version"]` (passes) and `["git", "no-such-subcommand"]` (fails) in a temp dir.

Commands you may run: pnpm -w lint, pnpm -w typecheck, pnpm --filter @moonlighter/crew test.
Work autonomously through both tasks in this one turn. Do not stop to announce what you will do next; end your turn only when `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` all pass, or when you hit a blocker you cannot resolve (then say exactly what blocked you).
Reply with the files changed and the final output of the three commands.
