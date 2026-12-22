One fix in apps/crew/src/dashboard/page.ts only (plus a test in page.test.ts). Never run inline-code commands.
At the end of the main browser <script> (~lines 2276-2280) there are leftover lines that reference `explainerHtml` and `explainerCss` as browser variables, which do not exist in the browser ("explainerHtml is not defined"):
    // Inject explainer content after main script
    const howPanel = document.getElementById("how-panel");
    howPanel.innerHTML = explainerHtml;
    const styleEl = document.getElementById("explainer-css");
    styleEl.textContent = explainerCss;
The explainer HTML and CSS are already rendered on the server (`${explainerHtml()}` in the how panel, `${explainerCss()}` in the style tag). Delete these five lines. Add a test that the rendered page's scripts do not contain `= explainerHtml` or `= explainerCss`.
Run `pnpm --filter @moonlighter/crew exec vitest run src/dashboard/page.test.ts --testTimeout=8000` and `npx eslint apps/crew/src/dashboard/page.ts apps/crew/src/dashboard/page.test.ts`.
