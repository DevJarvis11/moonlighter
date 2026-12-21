One fix: demo mode still uses the real model. Edit only apps/crew/src/demo.ts, apps/crew/src/demo.test.ts, apps/crew/src/main.ts. No commands except the final check; do not commit.
Claude Code's keyless run: every demo item fails in review with `Model provider glm5 failed: 401 Invalid bearer token`, because main.ts always builds `createModelProvider(cfg)`.
1. demo.ts: `export function createDemoModel(modelId: string)` returning `scriptedModel({ id: modelId, turns: Array.from({ length: 50 }, () => ({ content: JSON.stringify({ verdict: "approve", reason: "demo: scripted reviewer" }) })) })` from "@future-agi/omega-core/testing". The id must equal cfg.model.id so the workflow's agent and the spend ledger's price table match.
2. main.ts: in demo mode use `createDemoModel(cfg.model.id)` instead of createModelProvider(cfg). Nothing in demo mode may call the network.
3. demo.test.ts: createDemoModel("glm5").id === "glm5".
Then run `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` and reply with the output.
