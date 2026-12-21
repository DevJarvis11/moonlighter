Finish Task 10 part A of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md: write the REAL tests in apps/crew/src/workflows/fix-issue.test.ts. Edit only that file. Do NOT run pnpm install/add, network or inline-code commands, and do not browse node_modules. Do not read the whole plan again; this prompt is self-contained. Do not commit.

Current state: tools.ts, fix-issue.ts and runner.ts are CORRECT. Claude Code verified them end to end with the harness in .prompts/harness-reference.ts (read it: it is a working script, run with tsx, that drives runItem/resumeOrRun with a real git temp repo + bare origin, an in-memory store, fake sonar/github recording calls, an in-process fake runTirion, and scriptedModel). Verified results:
- approve: steps input>prepare>fix>verify>review>decide_review>open_pr>gate>merge>final; calls tirion, openPr, gate, mergePr; item status merged, prNumber 7.
- reviewer reject: ...>decide_review>park_review>final; no openPr; item parked with parkReason "review rejected: no".
- gate ERROR: ...>gate>requeue>final; item queued, attempts 1, lastFeedback set.
- resume from the checkpoint whose completedNodeIds include "open_pr": resumeOrRun returns resumed true; calls after resume are only gate, mergePr; openPr NOT called again.

The test file currently has a syntax error near line 159 and every test is `it.skip`. Replace all skipped tests with real ones that port the harness into vitest (beforeEach: fresh temp repo under apps/crew/.test-tmp via mkdtemp; afterEach: rm -rf). Required tests, with the assertions above:
1. `happy path merges and records`
2. `reviewer reject parks without opening a PR`
3. `gate ERROR requeues with feedback, third failure parks`: three runs; before runs 2 and 3, reset the in-memory item's status as the night loop would (it is already "queued") and pass the updated item; the fake gate returns ERROR each time; expect attempts 1, then 2, then status parked with a parkReason mentioning the gate; fake runTirion called 3 times (each attempt makes a new commit, so give the fake tirion distinct content per call).
4. `verify failure parks`: fake runTirion writes `.github/x.yml` instead of the target file; item parked; no openPr.
5. `resume from a mid-run checkpoint skips completed steps` (as verified above).
6. `requeued item starts a fresh run`: after the gate-ERROR run (attempts now 1, latest checkpoint phase "finished"), resumeOrRun returns resumed false and runs tirion again.
Use a fresh scriptedModel per run (each has one scripted turn). Type fakes with `as unknown as FixDeps[...]` only where needed; no `any` (lint forbids unsafe any).

Run `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` until all pass, in this one turn. Do not stop to announce next steps. Do not skip or delete tests to make them pass. Reply with the final output of the three commands.
