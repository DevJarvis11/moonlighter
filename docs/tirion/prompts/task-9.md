Implement Task 9 (Reviewer agent) of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md exactly.
Read "Global Constraints" and "Review Focus" first; they apply (the model line in Global Constraints is exact).
Follow the steps in order: write the failing tests, run them and see them fail, implement, run them and see them pass.
Use exactly the file paths, names and signatures in the task's Interfaces block. Do not commit.

Environment facts (set up by Claude Code; do not redo):
- `@future-agi/omega-core@1.5.0` is installed in @moonlighter/crew (ESM). Import from "@future-agi/omega-core" and "@future-agi/omega-core/testing".
- READ docs/omega-reference/README.md and docs/omega-reference/39-crash-safe-workflow.mjs and .test.mjs first: they show real Omega 1.5.0 usage (agent spec with `tools: []`, `agentStep`, `defineWorkflow(...).workflow`, `OmegaRuntime`, `ProviderRegistry`, `ToolRegistry`, `AgentWorkflowRunner`, and how tests use a scripted model). docs/omega-reference/scripted-model.d.ts documents `scriptedModel` (it records every request). In those files `@omega/core` means `@future-agi/omega-core`.
- You MAY read type declarations under apps/crew/node_modules/@future-agi/omega-core/dist/ ONLY with targeted searches (grep for one symbol), never whole directories; nothing else under node_modules.
- NEVER run pnpm install/add, docker, network or inline-code commands (node -e, python -c). Your sandbox has no network; tests must not call a real model.

Requirements:
- model.ts: `createModelProvider(cfg: Config)` returns `chatCompletionsModel({ id: cfg.model.id, model: cfg.model.name, baseUrl: cfg.model.baseUrl, apiKey: cfg.secrets.bedrockKey })`.
- reviewer.ts: `reviewerSpec(modelId)` returns `{ id: "reviewer", name: "Behavior reviewer", instructions, model: modelId, tools: [] }`. The instructions state: the input contains the SonarQube issue (rule, file, line, message), the playbook if any, and a unified diff; approve only if the diff (a) resolves that exact issue and (b) preserves runtime behavior for every caller (same return values, same side effects, same algorithm and output format, no removed yields/returns that change control flow, no new language-version requirements beyond Python 3.10); reject on any doubt; reply with ONLY one line of JSON `{"verdict":"approve"|"reject","reason":"<one sentence>"}`.
- Also export `buildReviewInput(issue: SonarIssue, diffPatch: string, playbook?: string): string` used by the workflow; truncate the patch to 20,000 characters with a "[diff truncated]" marker (a truncated diff must lead the reviewer to reject; say so in the instructions).
- `parseReview` per the plan; never throws. Strip `<think>...</think>` (including a dangling `</think>` with no opening tag: drop everything before it) and ``` fences; first balanced `{...}` block; Zod schema `{ verdict: enum, reason: string.min(1) }`.
- Test `reviewer agent offers no tools`: build an OmegaRuntime with a ToolRegistry that HAS one registered dummy tool, a scriptedModel replying `{"verdict":"approve","reason":"ok"}`, run a 3-step workflow (inputStep -> agentStep("review", reviewerSpec(model.id), { input: "{{input.text}}" }) -> outputStep("final", { inputFrom: "nodes.review.content" })), then assert the recorded request offered no tools (empty or absent `tools`) and the output parses to approve.

Commands you may run: pnpm -w lint, pnpm -w typecheck, pnpm --filter @moonlighter/crew test.
Work autonomously through every step in this one turn. Do not stop to announce what you will do next; end your turn only when `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` all pass, or when you hit a blocker you cannot resolve (then say exactly what blocked you).
Reply with the files changed and the final output of the three commands.
