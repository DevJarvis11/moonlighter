One fix in apps/crew/src/main.ts and apps/crew/src/demo.ts (+ demo.test.ts). No commands except the final check; do not commit.
Keyless demo run: the review step fails with "Model provider glm5 does not declare provider-side maxOutputTokens enforcement (honorsMaxOutputTokens: true); physical attempt refused before dispatch." — Omega's spend ledger (block mode) refuses the scripted demo model. Nothing in demo mode costs money, so do not use the ledger there:
1. demo.ts: `export const demoBudgetFactory: typeof createNightBudget = (opts) => ({ model: opts.baseModel, ledger: { snapshot: () => ({ inputTokens: 0, outputTokens: 0, totalTokens: 0, usd: opts.spentUsd }) }, isExhausted: () => false, spentUsd: () => opts.spentUsd })` — match the exact return type of createNightBudget in apps/crew/src/core/budget.ts (read it; cast through `unknown` only if the ledger type cannot be satisfied).
2. main.ts: in demo mode pass `budgetFactory: demoBudgetFactory` in the NightDeps given to runNight. Real mode unchanged.
3. demo.test.ts: demoBudgetFactory returns the base model unchanged.
Then run `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` and reply with the output.
