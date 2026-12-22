# Moonlighter

[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=DevJarvis11_moonlighter&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=DevJarvis11_moonlighter) [![Coverage](https://sonarcloud.io/api/project_badges/measure?project=DevJarvis11_moonlighter&metric=coverage)](https://sonarcloud.io/summary/new_code?id=DevJarvis11_moonlighter) [![CI](https://github.com/DevJarvis11/moonlighter/actions/workflows/ci.yml/badge.svg)](https://github.com/DevJarvis11/moonlighter/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-B9A7F5.svg)](LICENSE)

**An overnight crew of AI agents that pays down SonarQube tech debt while your team sleeps.**

Moonlighter runs on [Omega](https://github.com/future-agi/omega). Every code change it makes is written by **Tirion**, and nothing is merged until the **SonarQube** quality gate passes on the pull request. In the morning you get small, reviewed, merged PRs and a short report of what happened overnight.

Built for the WeMakeDevs **Night Shift** hackathon (17–23 December 2026). The crew works on a fork of [streamlink](https://github.com/streamlink/streamlink) (BSD-2, about 7,400 tests): [DevJarvis11/streamlink](https://github.com/DevJarvis11/streamlink).

---

## Contents

- [Why](#why)
- [What it does](#what-it-does)
- [Architecture](#architecture)
- [The agents](#the-agents)
- [Crash safety: pull the plug](#crash-safety-pull-the-plug)
- [Safeguards](#safeguards)
- [How Omega, Tirion and SonarQube work together](#how-omega-tirion-and-sonarqube-work-together)
- [Tech stack](#tech-stack)
- [Repository layout](#repository-layout)
- [Getting started](#getting-started)
- [Morning Report and Mission Control](#morning-report-and-mission-control)
- [Pull-the-plug demo (no API keys)](#pull-the-plug-demo-no-api-keys)
- [Configuration](#configuration)
- [Results so far](#results-so-far)
- [Verify the overnight run yourself](#verify-the-overnight-run-yourself)
- [Development](#development)
- [Limitations](#limitations)
- [Other AI tools used](#other-ai-tools-used)
- [License](#license)

The full functional and technical design, with diagrams, is in [docs/PROJECT.md](docs/PROJECT.md), also as a Word document: [docs/Moonlighter-Design.docx](docs/Moonlighter-Design.docx).

---

## Why

Every codebase collects small static-analysis findings: a hash call that should say it isn't for security, a name that clashes with a constant, a test that compares a value with itself. Each one takes a few minutes to fix, so nobody prioritises them, and they pile up into debt that SonarQube reports every day.

That makes them a good job for a night shift:

- **Small and well-defined.** Each issue names a rule, a file and a line.
- **Verifiable.** Tests and SonarQube's own quality gate say whether a fix worked.
- **Boring for humans** but cheap for a model: about **$0.09 per fix** with the model we chose.

The hard part isn't writing the fix. It's making a crew a team would actually leave running unattended: one that never pushes to main, never merges a change that fails the gate, survives a crash halfway through a job, stays within budget, and tells you honestly what went wrong. Most of Moonlighter is that part.

## What it does

Each night, Moonlighter:

1. Reads the open SonarQube issues for the target repository.
2. Picks the ones it is allowed to fix: allowlisted rules, small effort, not in a forbidden path, no PR already open on that file.
3. For each issue, has Tirion make the smallest correct change, checks it, has a reviewer agent read it, opens a PR and waits for SonarQube.
4. Squash-merges only when the PR's quality gate is **OK**. Otherwise it sends the gate's findings back to Tirion (up to 3 attempts in total) and then parks the issue for a human.
5. Runs the full test suite on the main branch after every merge, and opens a revert PR if anything broke.
6. Writes a Morning Report: what merged, how much debt went away, what needs you, what went wrong, and what it cost.

## Architecture

```mermaid
flowchart LR
    subgraph Night["Night loop (pnpm crew run)"]
        direction TB
        S[Scout] --> Q[(Postgres queue<br/>work_items)]
        Q --> W
        subgraph W["Omega workflow: fix-issue (one per issue)"]
            direction LR
            P[prepare<br/>worktree + env] --> F[fix<br/>Tirion headless]
            F --> V[verify<br/>diff guard + tests]
            V --> R[review<br/>Omega agent]
            R --> O[open PR]
            O --> G[SonarQube<br/>PR gate]
            G -->|OK| M[squash-merge]
            G -->|ERROR| RQ[requeue with<br/>gate feedback]
            V -->|fail| PK[park]
            R -->|reject| PK
        end
        M --> PM[post-merge tests<br/>revert on failure]
        PM --> E[Night Editor<br/>Morning Report]
    end

    SQ[(SonarQube Cloud)] -.issues, gate.-> S
    SQ -.-> G
    GH[(GitHub fork)] -.PRs, merge.-> O
    GH -.-> M
    T[Tirion] -.edits code.-> F
    B[(GLM 5 on AWS Bedrock)] -.model.-> T
    B -.model.-> R
    DB[(Postgres<br/>checkpoints, events)] -.every step.-> W
```

**Data and control flow**

- The **night loop** (`apps/crew/src/night.ts`) is a long-running process. It resumes any interrupted work first, then scouts, then processes the queue one issue at a time. Between items it checks the stop conditions and writes a heartbeat every few minutes.
- Each issue runs as one **Omega workflow** (`apps/crew/src/workflows/fix-issue.ts`), a graph of tool steps and one agent step, with conditional and fallback edges for the park and requeue paths.
- **Postgres** holds the queue, a checkpoint for every workflow step, and an event log. The event log is also written as JSON lines to `runs/<night>.jsonl`.
- **Tirion** is run as a subprocess, headless, inside a dedicated git worktree for the issue.

## The agents

| Agent | Kind | What it does |
|---|---|---|
| **Scout** | Code + SonarQube API | Pages through open issues, keeps the allowlisted ones, ranks them by effort and queues them. Skips files that already have an open PR. |
| **Fixer** | Tirion (headless) | Gets a prompt naming the exact issue (rule, file, line, message), a fix recipe for that rule, and, on a retry, the quality gate's findings. Runs only the related tests. |
| **Verifier** | Code | Rejects an empty diff, too many files or lines, forbidden paths, suppression comments (`# noqa`, `NOSONAR`), a diff that misses the target file, and removed `yield` statements. Then runs the tests. |
| **Reviewer** | Omega agent (GLM 5) | Reads the diff with 25 lines of context and approves only behaviour-preserving changes. It has no tools and fails closed: an unreadable answer counts as a rejection. |
| **Gatekeeper** | Code + GitHub + SonarQube | Pushes `night/<issueKey>`, opens the PR (idempotently), waits until SonarQube has analysed **that exact commit**, then merges on OK or requeues on ERROR. |
| **Post-merge check** | Code | Runs the full test suite on the updated main branch. On failure it reverts the squash commit through a revert PR labelled `needs-human`. It never reverts when the night started with failing tests. |
| **Night Editor** | Omega agent (GLM 5) | Writes the Morning Report's headline and lessons from the night's facts. It never invents numbers and falls back to a fixed template if the model fails. |

## Crash safety: pull the plug

The hackathon's test is: *"stop it in the middle of a job, start it again, and it carries on from where it stopped."*

- **Write-through checkpoints.** Omega emits a checkpoint after every workflow superstep and awaits our handler, which writes it to Postgres before the next step starts. A `kill -9` loses at most the step that was running.
- **Resume, don't restart.** On start, the crew finds items still `in_progress` and resumes each one from its latest checkpoint, provided it belongs to the same attempt and isn't already finished.
- **Idempotent side effects.** Omega re-runs a tool step that was interrupted, so every side effect checks first: the worktree is reused, an existing PR for the branch is found rather than duplicated, and a merged PR reports `already_merged`.
- **The night continues.** A restart continues the same night rather than starting a new one, so the budget and the run log carry over.

`pnpm demo:pull-the-plug` proves it: it kills the crew with `kill -9` while it waits for the quality gate, restarts it, and checks that the job resumed from the same step without opening a duplicate PR.

## Safeguards

Before writing any code, we gave the same 5 real streamlink issues to 8 models. **Every model made at least one silent bad fix that still passed the tests**, for example:

- swapping md5 for sha256, which breaks a plugin whose server expects md5
- deleting a `yield`, which turns a generator into a normal function
- using Python 3.11-only regex syntax in a project that supports 3.10
- reporting success without changing anything

So the crew is built to distrust its own fixes:

| Safeguard | Where |
|---|---|
| Rule allowlist: only rules we have a reliable recipe for are merged automatically | `moonlighter.config.yaml` → `rules.allow` |
| Approval-only rules: risky rewrites are fixed and must pass the gate, but are never merged by the crew | `rules.approvalOnly` |
| Per-rule fix recipes in the prompt (e.g. S4790 → add `usedforsecurity=False`, never change the algorithm) | `rules.playbooks` |
| Diff guard: size limits, forbidden paths, no suppression comments, no removed `yield`, no empty diff | `apps/crew/src/core/guards.ts` |
| Independent reviewer agent that fails closed | `apps/crew/src/agents/reviewer.ts` |
| SonarQube PR quality gate, read for the exact commit pushed | `apps/crew/src/integrations/sonar.ts` |
| GitHub branch protection requiring the SonarQube check, enforced for admins too | fork settings |
| Post-merge full test run with automatic revert | `apps/crew/src/core/postmerge.ts` |
| Nightly $ cap through an Omega spend ledger | `apps/crew/src/core/budget.ts` |
| At most 3 files and 40 lines per PR, at most 4 PRs an hour | `limits` |
| `STOP` file kill switch, maximum hours, maximum items | `apps/crew/src/night.ts` |
| Pushes only `night/*` branches, with a GitHub token scoped to the fork alone | `apps/crew/src/integrations/git.ts` |
| Secrets are never passed to Tirion and are redacted from logs | `tirion.ts`, `logger.ts` |

## How Omega, Tirion and SonarQube work together

- **Omega** is the crew's runtime:
  - each issue is a `defineWorkflow` graph run by `AgentWorkflowRunner`, with branch and fallback edges
  - workflow checkpoints are persisted through `onEvent`, and resumed with `runner.resume`
  - the reviewer and the Night Editor are Omega agents
  - the nightly budget is a shared `createSpendBudgetLedger` bound to the model with `createSpendBudgetedModelProvider`, and carried over a restart with `initialSpend`
- **Tirion** writes every code change, run headless as `--format result-json --prompt-permission-mode fail-on-ask`. Its exit status, final text, token use and cost are parsed and recorded. It also wrote this repository: every line of application code in `apps/` and `packages/` came from Tirion.
- **SonarQube** decides:
  - its issues are the crew's work queue
  - its PR quality gate decides every merge
  - its findings on a failed gate are fed back into Tirion's next attempt
  - its debt measure is the night's headline number

  This repository is also analysed by SonarQube Cloud in CI, with coverage.

## Tech stack

| Layer | Choice |
|---|---|
| Language | TypeScript (strict), Node ≥ 22.18 |
| Monorepo | pnpm workspaces + Turborepo |
| Agent framework | Omega 1.5.0 (`@future-agi/omega-core`): workflows, agents, spend ledger |
| Coding agent | Tirion 0.5 (headless) |
| Model | GLM 5 (`zai.glm-5`) on AWS Bedrock (Mantle, OpenAI-compatible endpoint, `ap-south-1`), for both Omega and Tirion |
| Database | PostgreSQL 17 (Docker Compose) with Drizzle ORM and drizzle-kit migrations |
| Validation | Zod (config, environment, model output) |
| Logging | Pino JSON logs, mirrored to `runs/*.jsonl` |
| HTTP | undici with a shared keep-alive agent and timeouts |
| Tests | Vitest with coverage; database tests run against the Compose Postgres |
| CI | GitHub Actions: lint, typecheck, tests with coverage, SonarQube Cloud scan |
| Target repo | streamlink: Python 3.12, uv, pytest |

### Why these choices

- **GLM 5** came out best in a bake-off of 8 Bedrock models on 5 real issues. It produced the most correct fixes and was the only one to solve the two tricky ones without breaking behaviour, at about $0.09 per fix ($1.20 / $3.84 per million tokens).
- **No Redis, BullMQ or Temporal.** Omega's own durable workflows and checkpoints do that job, and a second queue would hide what Omega is doing.
- **Postgres** keeps the queue, checkpoints and events in one transactional store, which makes resume after a crash straightforward.

## Repository layout

```
moonlighter/
├─ apps/crew/src/
│  ├─ main.ts              CLI: run, resume, scout, report, dashboard
│  ├─ night.ts             the night loop: stop conditions, budget, rate limit, heartbeats
│  ├─ demo.ts              keyless demo: local git origin, fake GitHub/SonarQube/Tirion
│  ├─ agents/              scout, reviewer (Omega agent), night editor (Omega agent)
│  ├─ workflows/           fix-issue Omega workflow, its tools, runner with resume
│  ├─ integrations/        sonar, github, git, tirion, model, http
│  ├─ core/                diff guards, budget (Omega ledger), post-merge check, logger
│  ├─ report/              Morning Report data and rendering
│  └─ dashboard/           Mission Control: live state, history, run controls, log and proof, page, How it works demos
├─ packages/db/            Drizzle schema, migrations, queries
├─ packages/shared/        Zod config schema and shared types
├─ scripts/
│  ├─ pull-the-plug.sh     the crash-and-resume demo
│  └─ fake-tirion          deterministic Tirion stand-in for the demo
├─ runs/                   run logs (JSON lines), one file per night
├─ reports/                Morning Reports (HTML + Markdown)
├─ docs/                   implementation plan, Omega reference notes
├─ moonlighter.config.yaml target, rules, limits, model, polling
└─ docker-compose.yml      Postgres 17
```

## Getting started

**Requirements:** Docker, Node ≥ 22.18, pnpm, Python 3.12 with [uv](https://docs.astral.sh/uv/), and Tirion configured with a model provider.

```bash
git clone https://github.com/DevJarvis11/moonlighter.git
cd moonlighter
pnpm install
docker compose up -d db
cp .env.example .env
```

Fill in `.env`:

| Variable | What it is |
|---|---|
| `AWS_BEARER_TOKEN_BEDROCK` | Bedrock API key (used through the Mantle endpoint) |
| `AWS_REGION` | `ap-south-1` |
| `SONAR_TOKEN` | SonarQube Cloud token |
| `GH_TOKEN` | Fine-grained GitHub token for the target fork only: Contents and Pull requests read/write |
| `DATABASE_URL` | `postgres://moonlighter:moonlighter@localhost:54329/moonlighter` |

Point `moonlighter.config.yaml` at your fork (`target.repoPath`, `owner`, `repo`, `sonarProjectKey`), then:

```bash
pnpm crew scout --dry-run                       # what the crew would pick; changes nothing
pnpm crew run --hours 7 --budget 10             # a night: at most 7 hours and $10
pnpm crew resume                                # continue after a crash
pnpm crew report                                # write reports/<night>.html and .md
pnpm crew dashboard                             # Mission Control on http://127.0.0.1:4646
touch STOP                                      # ask the crew to stop after the current step
```

The same commands through `make` (run `make` alone to list them):

```bash
make setup                  # pnpm install, start Postgres, create .env from the example
make dashboard              # Mission Control on http://127.0.0.1:4646 (Start, Stop and Pull the plug are in the page)
make night HOURS=7 BUDGET=6 # start a night in this terminal
make stop                   # stop after the current step (writes STOP)
make resume                 # continue an interrupted night from its last checkpoint
make scout                  # preview the queue; changes nothing
make report                 # Morning Report for the latest night (NIGHT=<id> for another)
make verify NIGHT=<id>      # check a night's log covers 6 hours
make demo                   # crash-and-resume demo with fakes: no keys, no cost
make check                  # lint, typecheck, tests
```

## Morning Report and Mission Control

**The Night Shift Gazette.** After a night, `pnpm crew report` writes `reports/<night>.html` and `.md`. The facts (what merged, what was parked and why, incidents, debt before and after, spend against the budget) come straight from the database. Only the headline and the lessons are written by the Night Editor, an Omega agent that is given those facts and nothing else. If its answer doesn't validate, a fixed template is used. Items are counted by what happened to them *that night*, so a fix parked tonight and merged tomorrow shows up correctly in both reports.

**Mission Control.** `pnpm crew dashboard` serves Mission Control on `127.0.0.1:4646` (localhost only). It has three tabs:

- **Live.** What the crew is doing now: the current issue and the step it is on, a pipeline from Prepare to Merge with the active step lit, debt, spend and time against the night's limits, outcomes, the live feed, the queue (Up next) and the PRs. When nothing is running it shows "Off duty" and the last night's result.
- **Controls.** Start a night (hours and budget) or resume an interrupted one; "Stop after this step" writes the `STOP` file, so the crew finishes its current step and stops cleanly; "Pull the plug" sends `kill -9` to the crew process for the crash test, and "Resume night" then continues from the last checkpoint. A night started with `pnpm crew run` in a terminal shows up the same way (marked "Started in a terminal") and can be stopped or killed from the page. Every control request needs a custom header and a same-origin request, so another web page cannot trigger it.
- **Run log and proof.** The tail of `runs/<night>.jsonl`, and the same checks as `pnpm verify:run` (span, largest gap, start event) with the command to re-run them.
- **History.** Every night with its duration, outcomes, debt before and after, spend and stop reason, a merged-per-night chart, every PR, and links to each night's Morning Report, log and proof.
- **How it works.** Three interactive demos: one real fix (PR #3) stepped through all eight stages, the bad fixes from the model bake-off and the check that stops each one, and a simulated pull-the-plug with checkpoint and resume.

It reads the same Postgres tables and run logs the crew writes and streams updates with server-sent events, so it can be opened, closed or restarted during a night without touching the agents.

| Morning Report | Mission Control |
|---|---|
| ![The Night Shift Gazette](docs/images/morning-report.png) | ![Mission Control](docs/images/mission-control.png) |

| History | How it works |
|---|---|
| ![Mission Control history](docs/images/mission-control-history.png) | ![How it works](docs/images/mission-control-how.png) |

## Pull-the-plug demo (no API keys)

```bash
pnpm install
pnpm demo:pull-the-plug
```

Needs Docker, Node ≥ 22.18, pnpm and python3, and **no API keys**. The demo:

1. Creates a local git repository with three md5 findings, and runs the crew against it with a file-backed fake GitHub, a fake SonarQube and a deterministic fake Tirion. The reviewer is a scripted Omega model.
2. Waits until the first job has opened its PR and is waiting for the quality gate, then sends `kill -9` to the whole process group.
3. Restarts the crew and checks five things: the killed job finished as merged, its branch has exactly one PR, the log shows it resumed from the saved checkpoint, all three jobs merged, and the main branch has the three squash commits.

## Configuration

`moonlighter.config.yaml` (validated with Zod at start-up):

| Section | Key settings |
|---|---|
| `target` | repo path, owner/repo, base branch, SonarQube project, worktree root, `setupCommand` (`uv sync --frozen --group test`), `testCommand` |
| `rules` | `allow`: rules fixed and merged automatically (S4790, S5863, S1845, S1763); `approvalOnly`: rules fixed, reviewed and gated but never merged by the crew (S8786, regex backtracking), labelled `awaiting-approval` and listed under "Ready for your approval" in the Morning Report; `playbooks`: a fix recipe per rule |
| `limits` | 3 files and 40 lines per PR, 3 attempts, 30-minute effort ceiling, forbidden paths (CI config, lockfiles, `pyproject.toml`, env and secret files) |
| `model` | provider id, Bedrock model name, endpoint, prices per million tokens (used by the Omega spend ledger) |
| `tirion` | binary and timeout |
| `polling` | SonarQube/GitHub poll interval (45 s) and gate timeout (20 min) |

## Results so far

- **Night 1 (21 Dec, 22:34 → 01:42 IST, unattended):** 42 Tirion attempts, 13 PRs opened, **11 merged** ([#4](https://github.com/DevJarvis11/streamlink/pull/4)–[#13](https://github.com/DevJarvis11/streamlink/pull/13), [#15](https://github.com/DevJarvis11/streamlink/pull/15)), **2 waiting for human approval** (regex rewrites [#14](https://github.com/DevJarvis11/streamlink/pull/14), [#16](https://github.com/DevJarvis11/streamlink/pull/16)), 0 reverts, every post-merge test run green. Debt went from **655 to 645 minutes**. The safeguards parked 29 more: the reviewer agent rejected 20 diffs (for example a regex that stopped matching empty paths, and a fix that changed only one of two md5 calls) and 9 attempts failed outright. Its Morning Report is in [`reports/2026-12-21-2234.html`](reports/2026-12-21-2234.html).
- **What night 1 taught us:** it stopped after 3 h 7 min because it reached its $6 budget (Tirion's estimate) in the first hour of hard regex attempts. The crew now paces Tirion to 4 attempts an hour, and when the budget is reached it stops fixing but stays on duty until the night ends.
- **Night 2 (22 Dec, 10:01 → 17:01 IST, unattended):** **7 h 0 min with no human input; largest gap between log lines 5 minutes; `pnpm verify:run` passes all four checks.** The three issues left that the crew is allowed to fix were all regex rewrites, and the safeguards parked every one in the first 3 minutes (2 failed attempts, 1 reviewer rejection), so nothing unsafe was merged and debt held at 645 minutes. The crew then stayed on duty for the rest of the 7 hours: a heartbeat every 5 minutes (81 in total) and a fresh SonarQube scout every 30 minutes (14), looking for new work. Cost $0.63 by Tirion's estimate. Its Morning Report is in [`reports/2026-12-22-1001.html`](reports/2026-12-22-1001.html) and the log in [`runs/2026-12-22-1001.jsonl`](runs/2026-12-22-1001.jsonl).
- **Live trial on the fork (21 Dec):** 3 issues, **3 PRs merged** ([#1](https://github.com/DevJarvis11/streamlink/pull/1), [#2](https://github.com/DevJarvis11/streamlink/pull/2), [#3](https://github.com/DevJarvis11/streamlink/pull/3)). Each one passed the SonarQube gate and the full post-merge test run. Debt went from **675 to 655 minutes** for **$0.27** of model spend.
- **Quality gate passing on `main`** for this repository: 85% coverage overall (83% on new code), no bugs, no vulnerabilities, A ratings ([SonarQube Cloud](https://sonarcloud.io/summary/new_code?id=DevJarvis11_moonlighter)).
- **Built with Tirion:** 86 headless Tirion runs on GLM 5, $162 by Tirion's own local cost estimate (it prices cached tokens at the full rate; the AWS bill for the days posted so far came to roughly a third of Tirion's figure). The ledger of every run and every prompt is in [`docs/tirion/`](docs/tirion/).
- **Pull-the-plug, keyless:** `pnpm demo:pull-the-plug` passes all five checks; the log of a run is in `runs/pull-the-plug-*.log`.
- **The trials found real bugs, now fixed:** missing Python environments in fresh worktrees, a relative prompt path, failed jobs left in progress, and the reviewer's spend not being counted.
- **Honest note:** PR #1 renamed a constructor keyword argument. No caller in the repository used it, so behaviour didn't change, but it was the wrong way to fix that rule. The S1845 recipe now forbids renaming parameters.

Overnight runs and their Morning Reports are saved in `runs/` and `reports/`.

## Verify the overnight run yourself

Every line of `runs/<night>.jsonl` is one JSON object with an ISO-8601 UTC time, the night id and an event name. The crew writes a `heartbeat` every 5 minutes, even when the queue is empty, with the elapsed minutes, the queue size, merges, parks and spend so far.

```json
{"level":30,"time":"2026-12-21T11:44:26.333Z","nightId":"2026-12-21-1714","event":"night.started","data":{"budgetUsd":1,"hours":7,"maxItems":3,"maxPrsPerHour":4},"msg":"night.started"}
```

| Event | Meaning |
|---|---|
| `night.started` / `night.continued` | The run began, or restarted after a crash and picked up the same night |
| `debt.measured` | SonarQube technical debt (minutes) at the start |
| `tirion.finished` | Tirion finished a fix attempt |
| `pr.opened` | A pull request was opened on the fork |
| `item.merged` / `item.parked` / `item.failed` / `item.requeued` | What happened to each issue |
| `postmerge` | Full test suite on the fork's main after a merge |
| `heartbeat` | Every 5 minutes: elapsed time, queue, merges, spend |
| `night.finished` | Debt before and after, totals |

Check any log with one command. It uses only Node built-ins and needs no keys:

```bash
pnpm verify:run runs/<night>.jsonl --repo DevJarvis11/streamlink
```

It prints the first and last timestamps, the span, the largest gap between lines and the event counts, then checks that the span is at least 6 hours, no gap is longer than 15 minutes, and the night was started by the crew. With `--repo` it also lists the fork's pull requests created inside that window, using GitHub's own timestamps, so the log can be cross-checked against records that live outside this machine. SonarQube's analysis history on the fork gives a second independent timeline.

## Development

```bash
pnpm lint
pnpm typecheck
pnpm test             # Vitest; database tests use the Compose Postgres
pnpm test:coverage    # lcov reports for SonarQube
```

CI (`.github/workflows/ci.yml`) runs lint, typecheck and the tests with coverage against a Postgres service, then the SonarQube Cloud scan. The quality gate is shown on [SonarQube Cloud](https://sonarcloud.io/project/overview?id=DevJarvis11_moonlighter).

## Limitations

- Only rules with a dependable recipe are merged automatically. Regular-expression rewrites are approval-only: the crew fixes them and the PR must pass the gate, but a human merges. Insecure-HTTP and pseudo-random-number rules are left to people entirely.
- The free SonarQube Cloud plan analyses PRs only when they target the main branch, and offers no webhooks, so the crew polls.
- Tirion's own SonarQube checks (Vortex) need a paid Sonar subscription and are not used. The crew enforces the PR quality gate itself.
- The crew handles one issue at a time. That keeps PRs reviewable and within the hourly limit.

## Other AI tools used

- **Claude Code** (Anthropic), with **Claude** models. It wrote the implementation plan, the prompts given to Tirion, configuration (CI, SonarQube, Docker Compose, the crew config) and documentation. It also reviewed every Tirion change, debugged, and ran tests, trials and live checks. All application code was written by Tirion.

## License

MIT. See [LICENSE](LICENSE).
