Small fix in the Mission Control dashboard: pull requests that wait for a human are shown as "parked". Change nothing else.

1. apps/crew/src/dashboard/state.ts: add `awaitingApproval: boolean` to each entry of `DashboardState["prs"]`, true when the item's status is "parked" and its parkReason starts with "awaiting approval" (the same test the counts already use). Add a test in apps/crew/src/dashboard/state.test.ts.

2. apps/crew/src/dashboard/page.ts, browser script, both PR renderers (the Live "Pull requests" card around line 1965 and the History "All pull requests" table around line 2243):
   - pill class "awaiting" when pr.awaitingApproval is true (the Live renderer's current check `pr.status === "parked" && pr.status.includes("awaiting approval")` can never be true; replace it);
   - pill text "awaiting approval" when pr.awaitingApproval is true, otherwise pr.status as now (still passed through escapeHtml).
   Add a test in apps/crew/src/dashboard/page.test.ts that the page script contains the text "awaiting approval" for the pill.

Run: pnpm --filter @moonlighter/crew exec vitest run src/dashboard --maxWorkers=2 --minWorkers=1, then pnpm -w lint and pnpm -w typecheck.
Do not touch .env files, lockfiles, CI config, or any other file.
