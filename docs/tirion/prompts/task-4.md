Implement Task 4 (SonarQube client) of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md exactly.
Read "Global Constraints" and "Review Focus" first; they apply to this task.
Follow the steps in order: write the failing tests, run them and see them fail, implement, run them and see them pass.
Use exactly the file paths, names and signatures in the task's Interfaces block. Do not commit.

Environment facts (set up by Claude Code; do not redo):
- Dependencies are installed: `undici` in @moonlighter/crew (for `Agent`). NEVER run pnpm install/add, docker, network or inline-code commands (node -e, python -c), and do not read files under node_modules.
- Your sandbox has no network. These tests must not touch the network: every test injects `fetchImpl`.
- Recorded fixtures are in apps/crew/test/fixtures/sonar/ (see its README.md). Do not edit them. `issues-page1.json` was recorded with ps=3 (paging.total 97): for the paging test, have the fake fetch serve page 1 and page 2 from fixture data with a paging block your test controls (e.g. total 4, pageSize 3), and assert both pages were requested and all issues returned.
- `SonarIssue` is exported from @moonlighter/shared: `{ key, rule, component, file, line, message, effortMin, severity }`. `file` is the component with the `<projectKey>:` prefix removed. A missing `line` becomes 0; a missing `effort` becomes 0.
- Get `Config` from @moonlighter/shared. Tests build a Config object literal (no YAML/env needed).
- `waitForGate` must call `prAnalyzed(prNumber, sha)` before `gateStatus`, and must use only the injected `sleep`/`now` in tests (no real timers).

Commands you may run: pnpm -w lint, pnpm -w typecheck, pnpm --filter @moonlighter/crew test.
Work autonomously through every step in this one turn. Do not stop to announce what you will do next; end your turn only when `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` all pass, or when you hit a blocker you cannot resolve (then say exactly what blocked you).
Reply with the files changed and the final output of the three commands.
