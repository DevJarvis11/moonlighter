Add "approval-only" rules: issues the crew fixes and proves (Tirion fix, review agent, SonarQube PR quality gate) but never merges. They wait for a human in the Morning Report.

1. packages/shared/src/config.ts, RulesSchema: add `approvalOnly: z.array(z.string()).default([])`. Add a config test that it defaults to [] and parses a list.

2. apps/crew/src/agents/scout.ts: an issue is eligible if its rule is in `allow` OR in `approvalOnly` (both come from cfg.rules; extend the ctx type with `approvalOnly: string[]`, default empty). All other filters stay the same. When ranking, put allow-list issues before approval-only issues (keep the existing order within each group). Add tests: an approval-only rule is eligible; allow-list issues rank first.

3. apps/crew/src/workflows/tools.ts, the `merge` tool: before calling github.mergePr, if `cfg.rules.approvalOnly` includes this item's rule, do NOT merge. Instead:
   - `await github.addLabels(input.prNumber, ["awaiting-approval"])`
   - `await store.updateItem(item.id, { status: "parked", parkReason: \`awaiting approval: quality gate passed, PR #${input.prNumber}\` })`
   - log.info({ issueKey, prNumber }, "Awaiting human approval")
   - return `{ merged: false, awaitingApproval: true }`
   Find how the item's rule is available in tools.ts (the work item row has the rule); use that. Add tests in the existing tools/workflow test file: approval-only rule → mergePr not called, label added, item parked with that reason; allow-list rule → merged as before.

4. apps/crew/src/night.ts: when the workflow result is parked, the item.parked event must carry the item's real parkReason (the "awaiting approval: ..." text) and the prNumber when known. Today it uses `result.error ?? "parked"` (around line 198); if that loses the reason, read the updated work item's parkReason/prNumber instead. Add/adjust a test.

5. apps/crew/src/report/data.ts and render.ts: split parked items whose reason starts with "awaiting approval" into a new `awaitingApproval: Item[]` list (not in `parked`). Render a section "Ready for your approval" ABOVE "Needs your coffee", in both HTML and Markdown, each row with the rule, file and a link to the PR (https://github.com/{owner}/{repo}/pull/{n}); one-line intro: "These passed the SonarQube quality gate but touch rules a human must sign off. Review and merge, or close." Hide the section when empty. Keep the existing visual style. Add tests for the split and both renderers.

6. apps/crew/src/dashboard/state.ts: if it counts parked items, count awaiting-approval ones separately as `awaitingApproval` and show that number on the page next to parked. Keep it minimal.

Do not touch moonlighter.config.yaml, .env files, lockfiles, CI config or scripts/. Keep everything strict TypeScript; run `pnpm --filter @moonlighter/shared test` and lint if your sandbox allows. Database tests are run by the reviewer.
