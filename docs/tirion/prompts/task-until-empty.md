Add `--until-empty` to `pnpm crew run`. Edit only apps/crew/src/night.ts, apps/crew/src/night.test.ts, apps/crew/src/main.ts, scripts/pull-the-plug.sh. No commands except the final check (no cat -A, no command substitution, no inline interpreters); do not commit.
Claude Code's keyless run of scripts/pull-the-plug.sh: the kill/resume works, but the final `pnpm crew run --demo --max-items 3` never exits: the queue is empty, so it idles with heartbeats until the 7-hour limit, and the script never prints its proof.
1. NightOptions: `untilEmpty?: boolean`. In runNight, when untilEmpty is true and nextQueued returns null, re-scout once immediately; if the queue is still empty, finish with stoppedBy "done". Test: "until-empty stops when nothing is left".
2. main.ts: parse `--until-empty` for run (and resume implies it).
3. pull-the-plug.sh: use `--until-empty` on both crew invocations after the kill (`pnpm crew resume --demo --until-empty` is fine if resume already implies it). Keep everything else.
Then run `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` and `bash -n scripts/pull-the-plug.sh`; reply with the output.
