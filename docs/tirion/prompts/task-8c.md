One-line fix in apps/crew/src/core/guards.ts (Task 8, runTests) of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md. Edit only that file. Do NOT run pnpm install/add, network or inline-code commands. Do not commit.

Claude Code's test run: "runTests returns last 40 lines of output" fails (got 38 lines, expected 40): trailing newlines from stdout/stderr become empty lines that use up the 40-line tail, so real output is lost. Build the tail as:
  const combined = [stdout, stderr].filter((s) => s.trim() !== "").join("\n").trimEnd();
  const tail = combined.split("\n").slice(-40).join("\n");
Then run `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` until all pass, in this one turn. Reply with the final output.
