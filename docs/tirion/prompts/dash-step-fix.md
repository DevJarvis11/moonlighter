Bug in apps/crew/src/dashboard/state.ts (tests in apps/crew/src/dashboard/state.test.ts). Change nothing else unless typecheck needs it.

During a run Mission Control shows the current step as "Unknown" and lights no pipeline stage. Cause: the code uses `checkpoint.phase` as the workflow step, but `phase` is Omega's checkpoint phase ("after_superstep", "finished", "failed"). The workflow position is in `completedNodeIds` (already part of the checkpoints rows type). Real data from a run, in superstep order, completedNodeIds was:
  ["input"] → ["input","prepare"] → [...,"fix"] → [...,"verify"] → [...,"review"] → [...,"decide_review"] → [...,"open_pr"] → [...,"gate"] → [...,"merge"] → [...,"final"]

Fix, in the "Compute current job" block:
1. For the in-progress item pick the checkpoint with the highest `superstep` (not the first match). If several share the highest superstep, take the one with the most completedNodeIds.
2. Add and export `currentPhase(completedNodeIds: string[]): string`. Workflow order: ["prepare","fix","verify","review","decide_review","open_pr","gate","merge","final"]. Return the first node in that order that is NOT in completedNodeIds, mapping "decide_review" to "review" and "final" to "merge". If every node is completed return "merge". If completedNodeIds is empty return "prepare".
3. No checkpoint yet for the in-progress item → phase "prepare" (the job has just started), not "Unknown".
4. Keep phaseToStep, the `phases` list and stepIndex as they are, but compute them from currentPhase(...).

Tests:
- currentPhase([]) === "prepare"; currentPhase(["input"]) === "prepare"; currentPhase(["input","prepare"]) === "fix"; currentPhase(["input","prepare","fix","verify","review"]) === "review" (decide_review pending maps to review); currentPhase(["input","prepare","fix","verify","review","decide_review"]) === "open_pr"; currentPhase([...all through "gate"]) === "merge"; currentPhase([...all through "final"]) === "merge"
- buildState (or whatever the exported builder in state.ts is called; use the same helper the existing tests use) with an in_progress item and two checkpoints for it, superstep 2 with completedNodeIds ["input","prepare","fix"] and superstep 6 with completedNodeIds through "open_pr", both phase "after_superstep" → now.phase === "gate", now.step === "Waiting for SonarQube", now.stepIndex === 5
- in_progress item with no checkpoint → now.phase === "prepare", now.step === "Preparing worktree", now.stepIndex === 0
Update any existing test that relied on the old phase-as-step behaviour only as far as needed.

Verify with: pnpm --filter @moonlighter/crew exec vitest run src/dashboard/state.test.ts --testTimeout=8000 --hookTimeout=8000 --maxWorkers=2 --minWorkers=1 ; npx eslint apps/crew/src/dashboard ; pnpm --filter @moonlighter/crew exec tsc --noEmit -p .
Do not touch .env files, lockfiles, CI config, reports/ or runs/.
