Small polish in apps/crew/src/report/render.ts, with tests in apps/crew/src/report/render.test.ts. Change nothing else.

1. Add and export `debtSentence(before: number, after: number, merged: number): string` and use it in BOTH the HTML debt-meta line and the Markdown debt line (keep the Markdown bold around the debt part exactly as now: `**<debt part>** <merged part>`; HTML stays plain text inside .debt-meta). Debt part:
   - after < before: `Debt fell from ${before} to ${after} minutes.`
   - after > before: `Debt rose from ${before} to ${after} minutes.`
   - equal: `Debt held at ${before} minutes.`
   Merged part: `1 fix merged.` when merged is 1, otherwise `${merged} fixes merged.` (so 0 gives `0 fixes merged.`).
   To keep the Markdown bold split, export it as two functions instead if simpler: `debtPart(before, after)` and `mergedPart(merged)`; tests must cover both.
   Also use mergedPart for the no-debt branches (HTML `${mergedCount} fixes merged` and Markdown `**${mergedCount} fixes merged**`), keeping the trailing period from mergedPart.

2. Add and export `shortReason(reason: string): string` and apply it wherever an item reason is rendered (HTML .item-reason in both places, and both Markdown list loops). Rules:
   - collapse all whitespace runs (including newlines) to a single space and trim
   - remove markdown code fences (```...``` including the language tag) and backticks
   - if the result is longer than 160 characters, cut at the last space at or before 157 characters and append "…" (U+2026)
   - otherwise return it unchanged
   HTML must still escape the shortened text with escapeHtml.

Tests (vitest), add to render.test.ts:
- debtPart(655,645) === "Debt fell from 655 to 645 minutes."; debtPart(645,650) === "Debt rose from 645 to 650 minutes."; debtPart(645,645) === "Debt held at 645 minutes."
- mergedPart(1) === "1 fix merged."; mergedPart(0) === "0 fixes merged."; mergedPart(11) === "11 fixes merged."
- shortReason("review rejected: short") unchanged; a 400-char multi-line reason with a ``` code fence returns ≤ 161 chars, ends with "…", contains no newline and no "```"
- rendered Markdown for debtBefore=debtAfter=645 contains "**Debt held at 645 minutes.**" and not "fell"
Update any existing test that asserted the old "fixes merged" / "Debt fell" wording only as far as needed.

Verify with: pnpm --filter @moonlighter/crew exec vitest run src/report --testTimeout=8000 --hookTimeout=8000 --maxWorkers=2 --minWorkers=1 ; then npx eslint apps/crew/src/report ; then pnpm --filter @moonlighter/crew exec tsc --noEmit -p .
Do not touch .env files, lockfiles, CI config, reports/ or runs/.
