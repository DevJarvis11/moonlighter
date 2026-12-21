Small safety addition to Task 8 (guards) and Task 9 (reviewer) of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md (the plan now lists a new checkDiff reason "yield removed"). Edit only apps/crew/src/core/guards.ts, guards.test.ts and apps/crew/src/agents/reviewer.ts. Do NOT run pnpm install/add, network or inline-code commands, and do not browse node_modules. Do not commit.

Why: Claude Code ran the reviewer live on GLM 5. It approved this real diff, which silently turns a generator into a plain function (the `return` stays above it):
  -        # noinspection PyUnreachableCode,PyTypeChecker
  -        yield  # type: ignore[ty:invalid-yield]

1. guards.ts checkDiff: add reason exactly "yield removed" when the number of `yield` keywords on removed lines (lines starting with "-" but not "---") exceeds that on added lines ("+" but not "+++"). Count `/\byield\b/g` only in the code part of each line (strip a trailing `#` comment first; ignore lines whose code part is empty). Tests: the diff above -> reason present; `-        return\n-        yield\n+        yield from ()` -> not present (1 removed, 1 added); a removed comment line mentioning yield -> not present.
2. reviewer.ts instructions: add "Removing a `yield` statement changes a generator into a plain function; reject such a diff unless an equivalent `yield` or `yield from` remains in the same function."

Run `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` until all pass. Work autonomously in this one turn. Reply with the final output of the three commands.
