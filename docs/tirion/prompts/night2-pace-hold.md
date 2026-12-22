Two changes to the night loop in apps/crew/src/night.ts, wired in apps/crew/src/main.ts, with tests in apps/crew/src/night.test.ts. Touch no other source file. Never run inline-code commands or write outside the repo. Do not touch .env files, lockfiles or CI config.

Background: last night the crew spent its whole budget in 3 hours, because failed Tirion attempts are not rate limited (only opened PRs are), and when the budget was reached the loop ended the night. The night must keep running, paced, for the full --hours.

1. Pace attempts. Add `maxAttemptsPerHour: number` to NightOptions. Track the start time of every item processed in the main loop (each processItem call counts as one attempt, whatever its outcome). Before starting an item, if the number of attempts started in the last 60 minutes is >= maxAttemptsPerHour, wait until the oldest of them is 60 minutes old, exactly like the existing PR rate-limit wait: sleep in chunks of at most heartbeatMs, check stop conditions after each chunk (handling a "budget" result as in change 2), and emit heartbeats. When the wait starts, record one event "pace.wait" with data { attemptsInLastHour, maxAttemptsPerHour, waitMin } (waitMin rounded up). In main.ts set maxAttemptsPerHour: 4 for `crew run`. The demo (untilEmpty) must not be slowed: ignore the limit when opts.untilEmpty is true.

2. Stay on duty when the budget is reached. When the budget stop condition is hit (checkStopCondition returns "budget", or processItem throws the "budget exceeded" error, in the resume loop or the main loop) and opts.untilEmpty is not true: do not finish yet. Record one event "budget.reached" with data { costUsd, budgetUsd, elapsedMin }, then enter a hold loop: sleep heartbeatMs at a time, emit a heartbeat each heartbeatMs with the usual fields plus onHold: "budget", start no items and do not re-scout. Leave the hold loop when the STOP file exists (finish with "stop_file") or when --hours has elapsed (finish with "budget", so the summary still says what limited the night). With untilEmpty true, keep today's behaviour (finish with "budget" at once).
   Extract the duplicated heartbeat code into one helper inside runNight and use it everywhere.

Tests (fake now() and sleep(), no real waiting):
- with maxAttemptsPerHour 2 and 5 queued items, the third item starts only after 60 minutes, and a "pace.wait" event is recorded
- with untilEmpty true the attempt limit is ignored
- budget reached at 1 h with hours 3: "budget.reached" is recorded once, heartbeats with onHold "budget" continue, no further items are started, and the night finishes at 3 h with stoppedBy "budget"
- budget reached, then the STOP file appears: finishes with "stop_file"
- budget reached with untilEmpty true: finishes at once with "budget"
Keep all existing tests passing.

Run `pnpm --filter @moonlighter/crew exec vitest run src/night.test.ts --testTimeout=8000 --hookTimeout=8000 --maxWorkers=2 --minWorkers=1`, `npx eslint apps/crew/src/night.ts apps/crew/src/night.test.ts apps/crew/src/main.ts` and `pnpm -w typecheck --force`.
