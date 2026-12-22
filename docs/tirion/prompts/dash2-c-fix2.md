Fix one bug in apps/crew/src/dashboard/explainer.ts (and its test). Touch no other file.
In demo 3 ("Pull the plug"), after "kill -9" the `#killedOverlay` covers the whole panel including the buttons, so "Restart" and "Reset" cannot be clicked, and the dimming makes the buttons unreadable.
Change it so that:
- The overlay and the 60% dimming apply only to the list of step rows (wrap the rows in their own `position: relative` container and put the overlay inside that container). The buttons row and the console box are outside it and are never dimmed.
- The overlay always has `pointer-events: none` (remove the `:not([hidden])` rule that sets pointer-events: auto).
- The message "Process killed. Last checkpoint: after <step>." is shown in --rose at full opacity, not dimmed.
Add a test that the CSS for `.killed-overlay` never sets `pointer-events: auto`, and that in the HTML the buttons (#runBtn, #killBtn, #restartBtn, #resetBtn) are not inside the element that gets the dimmed class.
Run `pnpm --filter @moonlighter/crew exec vitest run src/dashboard/explainer.test.ts` and `npx eslint apps/crew/src/dashboard/explainer.ts apps/crew/src/dashboard/explainer.test.ts`.
