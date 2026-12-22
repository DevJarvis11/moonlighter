Fix in apps/crew/src/agents/editor.ts, with tests in apps/crew/src/agents/editor.test.ts. Change nothing else. Problem: the Night Editor model counts arrays itself and got it wrong (wrote "30 items parked" when 29 were parked).

1. In writeEditorial, add an optional field to the data parameter type: `awaitingApproval?: { file: string; rule: string }[]` (main.ts already passes the full report data, which has awaitingApproval; do not edit main.ts unless typecheck requires it).
2. Add exact counts to the facts JSON sent to the agent: `counts: { merged, parked, failed, awaitingApproval, incidents }` (array lengths; awaitingApproval defaults to 0), plus `debtReduced: debtBefore - debtAfter`. Add to the instructions under RULES: `5. Use the numbers in "counts" and "debtReduced" exactly; never count the arrays yourself.`
3. Add and export `headlineNumbersOk(headline: string, allowed: number[]): boolean`: extract every integer in the headline with /\d+/g; return true only if each one is in `allowed`. In writeEditorial, after parsing, compute allowed = [counts.merged, counts.parked, counts.failed, counts.awaitingApproval, counts.incidents, debtBefore, debtAfter, debtReduced, Math.round(hours), parked+failed, and the four-digit year of the facts date]. If the check fails, keep the agent's lessons but replace the headline with fallbackEditorial(data).headline, and return source "agent".
4. Fix fallbackEditorial wording: n === 1 → "Overnight the crew merged 1 fix and paid down X minutes of debt."; when debtReduction <= 0 and n > 0 → "Overnight the crew merged N fixes." (or "1 fix.").

Tests:
- headlineNumbersOk("11 fixes merged; 29 parked", [11,29,10]) === true
- headlineNumbersOk("11 fixes merged; 30 parked", [11,29,10]) === false
- headlineNumbersOk("No numbers here", []) === true
- writeEditorial with a fake model whose reply is {"headline":"5 fixes merged","lessons":["a"]} and data with 2 merged items → headline equals the fallback headline for 2 merged, lessons equal ["a"]. Use the same fake-model approach the existing editor tests use.
- fallbackEditorial with 1 merged and debt 10→5 → "Overnight the crew merged 1 fix and paid down 5 minutes of debt."

Verify with: pnpm --filter @moonlighter/crew exec vitest run src/agents/editor.test.ts --testTimeout=8000 --hookTimeout=8000 --maxWorkers=2 --minWorkers=1 ; npx eslint apps/crew/src/agents ; pnpm --filter @moonlighter/crew exec tsc --noEmit -p .
Do not touch .env files, lockfiles, CI config, reports/ or runs/.
