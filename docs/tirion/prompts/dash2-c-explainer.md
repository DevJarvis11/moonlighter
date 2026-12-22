# Mission Control v2, part C: the interactive "How it works" tab

Create only `apps/crew/src/dashboard/explainer.ts` and `apps/crew/src/dashboard/explainer.test.ts`. Touch no other file. Add no dependencies.
Run tests with `pnpm --filter @moonlighter/crew exec vitest run src/dashboard/explainer.test.ts`, then `pnpm -w lint --force` and `pnpm -w typecheck --force`.

Export three functions that another task will embed in the Mission Control page:
```ts
export function explainerHtml(): string // markup for <section id="how">…</section>, no <html>/<body>
export function explainerCss(): string  // CSS, every selector prefixed with `#how `
export function explainerJs(): string   // plain browser JS (an IIFE, no modules, no external requests), wires the three demos below
```
Use these CSS variables (they exist on the page): --black #000000, --graphite #16151C, --ghost #B9A7F5, --mist #EEEAF8, --dusk #8C87A0, --rose #E39AB0.
Style: Apple-like and quiet. Black background, graphite panels, ghost purple for the one active thing, mist text, dusk secondary text, rose only for "stopped/failed". Sentence case everywhere, never text-transform uppercase, no emoji, no gradients, no drop shadows. Large calm headings (font-weight 600, letter-spacing -0.02em). Code in ui-monospace. Buttons: pill shaped, 1px ghost border, ghost text; the primary one ghost background with black text; visible :focus-visible outline in --ghost.
All motion goes through CSS transitions of 300–500 ms and is disabled under `@media (prefers-reduced-motion: reduce)` (and the Play/auto-advance must not autoplay then: it moves one step per click instead). Everything must work with the keyboard; buttons are real <button>s with aria-labels where the text is not enough; the stepper uses aria-current on the active stage.
All text below is exact content; do not invent other numbers or claims.

## Intro (top of the section)
Heading: "How Moonlighter works"
Paragraph: "Every night an Omega agent crew takes open SonarQube issues from the target repository and fixes them one at a time. Tirion makes every code change. Nothing is merged until SonarQube's pull-request quality gate passes the exact commit. The three demos below show one real fix, the bad fixes the crew refuses, and what happens when you pull the plug."

## Demo 1: "One issue, start to finish"
A horizontal track of 8 stages (wraps to a vertical list under 760 px) with a small ghost dot ("the packet") that slides to the active stage. Below the track, a detail panel for the active stage. Controls: "Previous", "Next", "Play" (toggles to "Pause"; advances every 2.8 s and stops at the last stage), and each stage label is itself a button. Starts on stage 1.
The example is real: PR #3 on DevJarvis11/streamlink, file src/streamlink/plugins/vinhlongtv.py, rule python:S4790, SonarQube message "Make sure that hashing data is safe here.", merged on 21 Dec 2026.
Stages (title / who / what happens / why it exists):
1. Scout / Code and the SonarQube API / "Reads open issues, keeps only allowed rules and small fixes outside forbidden paths, skips files that already have an open PR, and queues them smallest first." / "Small, well-defined issues are the ones a model can fix safely overnight."
2. Fix / Tirion, headless / "Gets a prompt naming the exact rule, file, line and message, plus the rule's fix recipe: for S4790, add usedforsecurity=False and never change the algorithm." / "Every code change goes through Tirion, in its own git worktree and branch night/<issue key>."
3. Verify / Diff guard and related tests / "Rejects empty diffs, more than 3 files or 40 lines, forbidden paths, suppression comments and removed yield statements, then runs the tests for the changed file." / "Tests alone missed silent bad fixes in the model bake-off."
4. Review / Omega reviewer agent on GLM 5 / "Reads the diff with 25 lines of context and returns approve or reject with one sentence. An answer it cannot parse counts as a reject." / "A second opinion that looks for behaviour changes, not style."
5. Pull request / GitHub / "Pushes the branch and opens the PR, or reuses the PR that already exists for that branch." / "Re-running this step after a crash never opens a second PR."
6. Quality gate / SonarQube Cloud / "Waits until SonarQube has analysed the pushed commit, then reads the PR quality gate for that exact commit." / "This is the merge rule: no OK from SonarQube, no merge."
7. Merge / Gatekeeper / "Gate OK: squash-merge with the expected commit. Gate ERROR: the gate's failed conditions go back to Tirion, up to 3 attempts, then the issue is parked for a human. Rules marked approval-only are labelled awaiting-approval instead of merged." / "Risky rules still get fixed overnight, but a person merges them."
8. Post-merge check / Full test suite on main / "Runs the whole suite after each merge and opens a revert PR if it fails." / "main stays green even if something slipped through."
The detail panel for stages 2–8 also shows the real diff of PR #3 (show it once, in a <pre>, with removed lines in rose and added lines in ghost):
```
-        dthash = md5(dtstr.encode()).hexdigest()
+        dthash = md5(dtstr.encode(), usedforsecurity=False).hexdigest()
-            "X-SFD-Key": md5(key_access.encode()).hexdigest(),
+            "X-SFD-Key": md5(key_access.encode(), usedforsecurity=False).hexdigest(),
```
and a status line per stage: 1 "Queued: python:S4790 in vinhlongtv.py, effort 30 min", 2 "Tirion changed 2 lines", 3 "Diff guard passed, related tests passed", 4 "Reviewer: approve", 5 "Opened PR #3", 6 "Quality gate: OK", 7 "Merged PR #3", 8 "Post-merge tests passed".

## Demo 2: "Bad fixes it refuses"
Intro line: "Before writing any code, 5 real issues were given to 8 models. Every model made at least one fix that still passed the tests but was wrong. Pick one to see which check stops it."
Five buttons (cards) with a title and one line:
- "Swapped md5 for sha256" / "The VK plugin's server expects md5, so the plugin breaks." -> stopped by "Fix recipe" (the prompt says keep the algorithm, add usedforsecurity=False) and backed up by "Reviewer agent".
- "Deleted a yield" / "A generator silently becomes a plain function." -> stopped by "Diff guard" (removed yield is rejected).
- "Python 3.11-only regex" / "streamlink still supports Python 3.10." -> stopped by "Approval-only rule" (regex rule S8786 is never merged by the crew; its recipe also forbids 3.11-only syntax).
- "Reported success, changed nothing" / "Exit code 0 and an empty diff." -> stopped by "Diff guard" (empty diff is a failure).
- "Weakened a test" / "Made a test pass instead of fixing the code." -> stopped by "Reviewer agent".
Next to the cards, a vertical chain of the 7 checks in order: "Rule allowlist", "Fix recipe", "Diff guard", "Related tests", "Reviewer agent", "SonarQube PR gate", "Post-merge tests". Selecting a card animates a marker down the chain, checks it passes turn ghost, the stopping check turns rose with the label "Stopped here", later checks dim. Default: nothing selected, chain idle, hint text "Select a bad fix".

## Demo 3: "Pull the plug"
Explain in one paragraph: "The crew saves a checkpoint to Postgres after every workflow step, before the next one starts. If the process is killed, a restart continues the same night from the last checkpoint. The step that was running runs again, so every step first checks whether its side effect already happened."
A simulated run of the 7 workflow steps prepare, fix, verify, review, open_pr, gate, merge, each as a row with a state: waiting / running / done (checkpoint saved) / interrupted.
Buttons: "Run" (steps advance every 1.2 s), "kill -9" (enabled only while running), "Restart" (enabled only after a kill), "Reset".
- On "kill -9": stop the timer, the running step becomes "interrupted" (rose), the whole demo panel dims to 60 % opacity with a line "Process killed. Last checkpoint: after <last done step>."
- On "Restart": un-dim, log lines appear one by one in a small console box: "Latest night is still running: continue it", "Found 1 item in progress with a checkpoint after <step>", "Resuming at <interrupted step>", and when the re-run step is open_pr: "Branch night/AaKE9WKbMiYttWTswFPi already pushed: reuse it" and "PR #3 already open for this branch: reuse it, no duplicate"; when it is merge: "PR #3 already merged: treat as success". Then the run continues to the end and shows "Done: one PR, merged once."
- "Reset" returns to the start. Under reduced motion the steps still advance (timers are fine), only CSS transitions are off.

## Tests (explainer.test.ts)
- explainerHtml contains the three demo headings, the 8 stage titles, the 5 bad-fix titles, the 7 check names, "PR #3", "usedforsecurity=False", and buttons "Play", "kill -9", "Restart".
- explainerCss prefixes every rule with `#how ` (check every selector outside @media/@keyframes blocks), contains `prefers-reduced-motion`, does not contain `text-transform: uppercase` nor `box-shadow` nor `gradient`.
- explainerJs is a single IIFE, contains no `fetch(`, no `import`, no `http`.
- Run the JS in a minimal fake: evaluate it with `new Function` against a tiny stub `document` is NOT required; instead parse it with `new Function(js)` to prove it is valid syntax.
