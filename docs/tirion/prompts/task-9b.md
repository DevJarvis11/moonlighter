Finish Task 9 (Reviewer agent) of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md. Edit only apps/crew/src/agents/reviewer.ts, reviewer.test.ts and apps/crew/src/integrations/model.ts. Do NOT run pnpm install/add, docker, network or inline-code commands, and do not browse node_modules. Do not commit.

Failures found by Claude Code:
1. Test "reviewer agent offers no tools" throws inside Omega: `TypeError: Cannot read properties of undefined (reading 'trim')` at validateWorkflowAtDepth, called from defineWorkflow (reviewer.test.ts:134). defineWorkflow requires a `name`, as in docs/omega-reference/39-crash-safe-workflow.mjs: `defineWorkflow({ id: "review-test", name: "Review test", steps: [...] })`. Typecheck also reports this call is not assignable to DefineWorkflowOptions; fix it the same way.
2. Lint: reviewer.test.ts:140 "Unsafe assignment of an `any` value"; :161 "Unnecessary conditional" on `??` (the field is not nullable: drop the `??`, or check `toBeUndefined()`/`toEqual([])` according to its declared type); :173 wrap the number in `String(...)` in the template literal.

Run `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` until all pass. Work autonomously in this one turn; do not stop to announce next steps. Reply with the final output of the three commands.
