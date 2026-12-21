# Moonlighter

Moonlighter is an overnight crew of AI agents that pays down SonarQube tech debt in a Python repository while you sleep. Every code change is written by **Tirion**, the crew runs on **Omega**, and nothing is merged until the **SonarQube** quality gate passes on the pull request.

Built for the WeMakeDevs **Night Shift** hackathon (17–23 December 2026). The crew works on a fork of [streamlink](https://github.com/streamlink/streamlink): [DevJarvis11/streamlink](https://github.com/DevJarvis11/streamlink).

## How a night works

1. **Scout** reads the open SonarQube issues for the target repo and queues the ones the crew may fix. It only takes issues whose rule is on the allowlist and whose file has no open PR, and it skips forbidden paths such as CI config, lockfiles and secrets.
2. **Fixer** opens a fresh git worktree on branch `night/<issueKey>` and runs Tirion headless with a prompt that names the exact issue (rule, file, line, message) plus a fix recipe for that rule.
3. **Verify** rejects the change if it's empty, too large, touches a forbidden path, adds a suppression comment, misses the target file or removes a `yield`. Then it runs the tests.
4. **Reviewer**, an Omega agent, reads the diff with 25 lines of context and rejects anything that changes behaviour. If its answer can't be parsed, the change is rejected.
5. **Gatekeeper** pushes the branch, opens the PR, and waits for SonarQube to analyse that exact commit. If the gate passes, it squash-merges. If the gate fails, the gate's findings go back to Tirion for another attempt (3 at most). After that the issue is parked with the `needs-human` label.
6. **Post-merge check** runs the full test suite on the main branch after every merge. If the tests fail, the crew opens a revert PR and records an incident.
7. **Night Editor**, an Omega agent, writes the Morning Report: what was merged, what needs you, what went wrong, and what it cost.

Each issue runs as one Omega workflow:

```
prepare → fix (Tirion) → verify → review → open PR → SonarQube gate → merge
                │           │         │                     │
                └───────────┴─────────┴──── park ◄──────────┴── requeue with gate feedback
```

## Why it is safe to leave running

- **It survives a crash.** Every workflow step is checkpointed to Postgres as it finishes. After a `kill -9` the crew resumes the same attempt from the last checkpoint, and every side effect checks before acting (existing branch, existing PR, already merged), so nothing is done twice.
- **It has a budget.** One Omega spend ledger holds the nightly cap for the whole night, and Tirion's spend counts against it too. When the cap is reached, Omega refuses the next model call and the crew stops.
- **It can be stopped.** Create a file named `STOP` in the repo root and the crew finishes the current step and stops.
- **It never pushes to main.** It pushes only `night/*` branches, with a GitHub token scoped to the fork alone. Branch protection on the fork requires the SonarQube check.
- **Changes stay small.** Each PR may touch at most 3 files and 40 lines, and the crew opens at most 4 PRs an hour.
- **It knows its limits.** Rules where every model we tested made silent bad fixes (insecure HTTP, pseudo-random numbers, regex rewrites) are left for a human.

## Run it

Requirements: Docker, Node ≥ 22.18, pnpm, Python 3.12 with uv, and Tirion configured with a model.

```bash
pnpm install
docker compose up -d db
cp .env.example .env        # fill in the Bedrock key, SONAR_TOKEN, GH_TOKEN
pnpm crew scout --dry-run   # show what the crew would pick, changes nothing
pnpm crew run --hours 7 --budget 10
pnpm crew report            # writes reports/<night>.html and .md
```

Run log: `runs/<night>.jsonl`.

### Pull-the-plug demo (no API keys needed)

```bash
pnpm install
pnpm demo:pull-the-plug
```

This starts the crew against a local demo repository with fake GitHub, SonarQube and Tirion, kills it with `kill -9` while it waits for the quality gate, restarts it, and checks that it resumed from the same step without opening a duplicate PR.

## Stack

TypeScript (strict) monorepo with pnpm and Turborepo · Omega 1.5.0 (workflows, agents, spend ledger) · Tirion (headless) · GLM 5 on AWS Bedrock · PostgreSQL 17 with Drizzle · Zod · Pino · Vitest · GitHub Actions with SonarQube Cloud.

## Other AI tools used

- **Claude Code** (Anthropic), using **Claude** models. It wrote the specs, the prompts given to Tirion, configuration and docs. It also reviewed Tirion's diffs, debugged, and ran tests and live checks. All application code was written by Tirion.

## License

MIT. See [LICENSE](LICENSE).
