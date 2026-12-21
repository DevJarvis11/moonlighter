Continue Task 1 of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md. Steps 1 and 2 are done: the scaffold exists and `pnpm install` has already been run by Claude Code (dependencies are installed; esbuild's build is approved in pnpm-workspace.yaml). Do NOT run pnpm install or any network command.

Review fixes to apply, then finish Steps 3 and 4:
1. packages/shared/src/index.test.ts: use Vitest's expect, exactly: `it("exports VERSION", () => expect(VERSION).toBe("0.1.0"))` (import `expect` from vitest).
2. Step 3: implement `export const VERSION = "0.1.0";` in packages/shared/src/index.ts.
3. Packages with no tests yet (apps/crew, packages/db) must not fail `pnpm -w test`: add `--passWithNoTests` to their `test` and `test:coverage` scripts.
4. Step 4: run `pnpm -w lint`, `pnpm -w typecheck`, `pnpm -w test` and fix any failure in the Task 1 files until all three pass. Do not loosen `strict` or the typescript-eslint strictTypeChecked config to make them pass.

Do not modify files outside Task 1's Files list. Do not commit.
Work autonomously through every step in this one turn: edit files, run the commands, fix failures. Do not stop to announce what you will do next, and do not end your turn until all three commands pass, or until you hit a blocker you cannot resolve (then say exactly what blocked you).
When done, reply with the list of files changed and the final output of the three commands.
