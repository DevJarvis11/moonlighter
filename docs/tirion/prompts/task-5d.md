One-line change in apps/crew/src/integrations/git.ts (diffSummary), per docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md Task 5 (updated). Edit only git.ts and git.test.ts. Do NOT run pnpm install/add, network or inline-code commands. Do not commit.

The patch returned by diffSummary must include 25 lines of context: use `git diff --cached -U25` for the patch (keep `--numstat` for the counts unchanged). Add a test: in a file of 60 lines, change line 30; the patch contains line 5 and line 55 as context lines (prefixed with a space).

Run `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` until all pass, in this one turn. Reply with the final output.
