Implement Task 2 of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md exactly.
Read "Global Constraints" and "Review Focus" first; they apply to this task.
Follow the steps in order: write the failing tests, run them and see them fail, implement, run them and see them pass.
Use exactly the file paths, names and signatures in the task's Interfaces block.
Do not modify files outside the task's Files list, except as listed under "Also allowed" below. Do not commit.

Environment facts (set up by Claude Code; do not redo):
- Dependencies are already installed: zod 4 and yaml in @moonlighter/shared; pino and @moonlighter/shared (workspace) in @moonlighter/crew. NEVER run pnpm install / pnpm add or any network command.
- Zod is version 4: use its v4 API.
- .env.example exists; never create or edit any .env* file.

Also allowed in this task:
- turbo.json: make `lint`, `typecheck`, `test` and `test:coverage` depend on `^build` (crew now imports @moonlighter/shared's built output), and give `build` `dependsOn: ["^build"]`.
- packages/shared/src/index.ts: re-export from ./config.js and add the `SonarIssue` type only if Task 2 needs it (it does not; leave SonarIssue for Task 3).
- The logger test may write to a temporary directory (os.tmpdir()); it must clean up after itself.

Commands you may run: pnpm -w test, pnpm -w lint, pnpm -w typecheck, pnpm -w build, pnpm --filter <pkg> test.
Work autonomously through every step in this one turn: create and edit files, run the commands, fix failures. Do not stop to announce what you will do next, and do not end your turn until `pnpm -w lint && pnpm -w typecheck && pnpm -w test` all pass, or until you hit a blocker you cannot resolve (then say exactly what blocked you).
When done, reply with the list of files changed and the final output of the three commands.
