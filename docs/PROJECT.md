# Moonlighter: functional and technical design

Moonlighter is an overnight agent crew that pays down SonarQube technical debt in a code repository. Every code change is made by **Tirion**, every agent runs on **Omega**, and nothing is merged until the **SonarQube** pull-request quality gate passes it.

This document describes the whole system end to end: what it does for its users (functional), and how it is built and operated (technical). It reflects the code on `main` as of 21 Dec 2026.

## Contents

1. [Summary](#1-summary)
2. [Problem and goals](#2-problem-and-goals)
3. [Users and use cases](#3-users-and-use-cases)
4. [Functional requirements](#4-functional-requirements)
5. [Non-functional requirements](#5-non-functional-requirements)
6. [System context](#6-system-context)
7. [Architecture](#7-architecture)
8. [The agents](#8-the-agents)
9. [The night loop](#9-the-night-loop)
10. [The fix-issue workflow](#10-the-fix-issue-workflow)
11. [One issue, step by step](#11-one-issue-step-by-step)
12. [Work item lifecycle](#12-work-item-lifecycle)
13. [Crash safety and resume](#13-crash-safety-and-resume)
14. [Safeguards](#14-safeguards)
15. [Data model](#15-data-model)
16. [Events and the run log](#16-events-and-the-run-log)
17. [Integrations](#17-integrations)
18. [Morning Report](#18-morning-report)
19. [Mission Control](#19-mission-control)
20. [Configuration](#20-configuration)
21. [Command-line interface](#21-command-line-interface)
22. [Security](#22-security)
23. [Cost model](#23-cost-model)
24. [Testing and quality](#24-testing-and-quality)
25. [Deployment and operations](#25-deployment-and-operations)
26. [Model selection](#26-model-selection)
27. [How the project was built](#27-how-the-project-was-built)
28. [Results](#28-results)
29. [Limitations](#29-limitations)
30. [Roadmap](#30-roadmap)
31. [Glossary](#31-glossary)

---

## 1. Summary

| | |
|---|---|
| **What** | An unattended crew of agents that fixes SonarQube issues one at a time, overnight |
| **Who for** | Engineering teams that track code quality in SonarQube and never find time for the backlog |
| **Merge rule** | A change merges only if the SonarQube PR quality gate for that exact commit is OK |
| **Target used** | `DevJarvis11/streamlink`, a fork of the open-source streamlink project (Python, 7,387 tests) |
| **Runtime** | Omega 1.5 (Future AGI) workflows and agents, TypeScript on Node 22+ |
| **Code changes** | Tirion 0.5 (Sonar), run headless |
| **Model** | GLM 5 (`zai.glm-5`) on AWS Bedrock, one model for every agent |
| **Store** | PostgreSQL 17: queue, checkpoints, events |
| **Built for** | WeMakeDevs Night Shift hackathon, 17–23 Dec 2026, solo |

## 2. Problem and goals

Static analysers report many small findings: a hash call that should declare it is not used for security, a method whose name clashes with a constant, a test that compares a value with itself. Each takes minutes to fix, so none is ever the priority, and together they become debt that SonarQube reports every day. On the target fork there were **97 open issues** (76 in Python code) and **675 minutes** of measured debt.

These issues suit a night shift because they are well defined (rule, file, line), verifiable (tests and the quality gate) and cheap to fix with a model. The difficulty is trust: a team must be able to leave the crew running without watching it.

**Goals**

- Fix eligible issues with the smallest correct change, one PR per issue.
- Merge only what SonarQube's PR quality gate passes, and never push to the main branch.
- Survive being killed at any moment and continue from where it stopped.
- Stay inside a nightly budget and an hourly PR rate.
- Report honestly each morning: what merged, what needs a person, what went wrong, what it cost.
- Leave an audit trail that anyone can verify.

**Non-goals**

- Fixing every rule. Only rules with a dependable recipe are handled.
- Large refactors, dependency upgrades or CI changes.
- Replacing human review of risky changes.

## 3. Users and use cases

| User | Wants to | How Moonlighter serves it |
|---|---|---|
| Team lead | See debt go down without spending sprint time | Nightly runs, Morning Report with debt before and after |
| Reviewer | Review only what needs judgement | Safe rules merge on their own; approval-only rules wait as labelled PRs |
| Platform owner | Control risk and cost | Rule allowlist, size limits, forbidden paths, budget, rate limit, STOP file |
| On-call engineer | Know what happened and fix a stuck run | Mission Control, JSONL run log, resume after a crash |
| Auditor or judge | Verify that work happened unattended | `pnpm verify:run` against the log and GitHub's own PR timestamps |

```mermaid
flowchart LR
    Lead([Team lead]) -->|reads| Report[Morning Report]
    Reviewer([Reviewer]) -->|merges or closes| Approval[Awaiting-approval PRs]
    Owner([Platform owner]) -->|sets| Config[moonlighter.config.yaml]
    OnCall([On-call]) -->|watches| MC[Mission Control]
    OnCall -->|runs| Resume[pnpm crew resume]
    Auditor([Auditor]) -->|runs| Verify[pnpm verify:run]
```

## 4. Functional requirements

| ID | Requirement | Where |
|---|---|---|
| FR-1 | Read open SonarQube issues for the target project, page by page | `integrations/sonar.ts` |
| FR-2 | Select issues whose rule is allowed or approval-only, effort ≤ 30 min, outside forbidden paths, with no open PR on the same file; rank allowed rules first, then by severity, effort and key | `agents/scout.ts` |
| FR-3 | For each issue, create an isolated git worktree and a `night/<issueKey>` branch, and install the project's environment | `workflows/tools.ts`, `integrations/git.ts` |
| FR-4 | Ask Tirion for the smallest correct fix, naming the exact rule, file, line and message, the rule's fix recipe, and the gate's findings on a retry | `workflows/tools.ts`, `integrations/tirion.ts` |
| FR-5 | Reject unsafe diffs, then run the related tests | `core/guards.ts` |
| FR-6 | Have a reviewer agent approve or reject the diff for behaviour changes | `agents/reviewer.ts` |
| FR-7 | Push the branch and open a PR, reusing an existing PR for the branch | `integrations/github.ts` |
| FR-8 | Wait until SonarQube has analysed the PR at the pushed commit, then read the PR quality gate | `integrations/sonar.ts` |
| FR-9 | Gate OK: squash-merge (allowed rules) or label `awaiting-approval` (approval-only rules). Gate ERROR: retry with the findings, up to 3 attempts, then park | `workflows/fix-issue.ts`, `tools.ts` |
| FR-10 | After each merge, run the full test suite on main and open a revert PR if it fails | `core/postmerge.ts` |
| FR-11 | Stop on time limit, budget, STOP file or item limit; cap PRs at 4 per hour; heartbeat every 5 minutes | `night.ts` |
| FR-12 | Resume interrupted work from the last checkpoint, continuing the same night | `night.ts`, `workflows/runner.ts` |
| FR-13 | Produce the Morning Report (HTML and Markdown) | `report/` |
| FR-14 | Serve Mission Control: live view, history, run log and proof, start/stop/kill controls for page and terminal runs, How it works demos | `dashboard/` |
| FR-15 | Write every event to Postgres and to `runs/<night>.jsonl` | `night.ts`, `core/logger.ts` |
| FR-16 | Verify a run log: span, gaps, events, PRs in the window | `scripts/verify-run.mjs` |
| FR-17 | Run a keyless crash-and-resume demo | `demo.ts`, `scripts/pull-the-plug.sh` |

## 5. Non-functional requirements

| Quality | Requirement | How it is met |
|---|---|---|
| Durability | A `kill -9` loses at most the running step | Write-through checkpoint after every workflow superstep |
| Idempotency | Re-running a step causes no duplicate side effect | Every side effect checks for existing branch, PR or merge |
| Safety | No unreviewed or ungated change reaches main | Seven independent checks (section 14) and branch protection |
| Cost control | Hard nightly ceiling | Omega spend ledger shared across agents, carried over restarts |
| Rate control | Limited blast radius | At most 4 PRs per hour, one issue at a time, ≤ 3 files and 40 lines per PR |
| Observability | Every action is visible and timestamped | Events table, JSONL log, heartbeats, Mission Control, report |
| Network resilience | No socket exhaustion on long nights | One keep-alive HTTP agent with timeouts; 45-second polling |
| Secrecy | Secrets never leak to the coding agent or logs | Env stripping for Tirion; Pino redaction |
| Quality | The crew's own code passes the gate | CI with lint, typecheck, tests, coverage, SonarQube scan |

## 6. System context

```mermaid
flowchart TB
    subgraph Machine["Operator's machine (WSL2, Docker)"]
        Crew["Moonlighter crew<br/>Node 22, TypeScript"]
        PG[("PostgreSQL 17<br/>Docker Compose")]
        Tirion["Tirion CLI<br/>headless"]
        Repo["Target clone<br/>+ git worktrees"]
        MC["Mission Control<br/>127.0.0.1:4646"]
    end
    Sonar["SonarQube Cloud<br/>org devjarvis11"]
    GH["GitHub<br/>DevJarvis11/streamlink"]
    Bedrock["AWS Bedrock (Mantle)<br/>GLM 5, ap-south-1"]

    Crew -->|"issues, PR gate, debt (HTTPS)"| Sonar
    Crew -->|"push night/* branches, PRs, merge (HTTPS)"| GH
    Crew -->|"reviewer + Night Editor prompts"| Bedrock
    Crew -->|"spawns per issue"| Tirion
    Tirion -->|"edits files"| Repo
    Tirion -->|"model calls"| Bedrock
    Crew -->|"queue, checkpoints, events"| PG
    MC -->|"reads"| PG
    GH -->|"PR analysis (automatic)"| Sonar
```

## 7. Architecture

### 7.1 Layers

```mermaid
flowchart TB
    CLI["CLI: main.ts<br/>run · resume · scout · report · dashboard"]
    Night["Night loop: night.ts<br/>stop conditions, rate limit, budget, heartbeat"]
    WF["Omega workflow: fix-issue.ts + tools.ts + runner.ts"]
    Agents["Agents: scout.ts · reviewer.ts · editor.ts"]
    Core["Core: guards.ts · budget.ts · postmerge.ts · logger.ts"]
    Int["Integrations: sonar.ts · github.ts · git.ts · tirion.ts · model.ts · http.ts"]
    Data["Data: @moonlighter/db (Drizzle) · @moonlighter/shared (Zod config)"]
    View["Views: report/ · dashboard/"]

    CLI --> Night --> WF
    WF --> Agents
    WF --> Core
    Agents --> Int
    Core --> Int
    WF --> Data
    Night --> Data
    View --> Data
```

### 7.2 Repository layout

```
moonlighter/
├─ apps/crew/src/
│  ├─ main.ts              CLI entry point
│  ├─ night.ts             night loop
│  ├─ demo.ts              keyless demo: local origin, fake GitHub/SonarQube/Tirion
│  ├─ agents/              scout, reviewer (Omega agent), editor (Omega agent)
│  ├─ workflows/           fix-issue graph, its tools, runner with resume
│  ├─ integrations/        sonar, github, git, tirion, model, http
│  ├─ core/                guards, budget, postmerge, logger
│  ├─ report/              Morning Report data and rendering
│  └─ dashboard/           Mission Control: state, history, controls, server, page, explainer
├─ packages/db/            Drizzle schema, migrations, queries
├─ packages/shared/        Zod config schema and shared types
├─ scripts/                pull-the-plug.sh, fake-tirion, verify-run.mjs
├─ runs/                   run logs, one JSONL file per night
├─ reports/                Morning Reports (HTML + Markdown)
├─ docs/                   this document, plans, Tirion ledger, images
├─ moonlighter.config.yaml
└─ docker-compose.yml
```

### 7.3 Key design decisions

| Decision | Alternative | Why |
|---|---|---|
| Omega workflows and checkpoints for durability | Redis, BullMQ, Temporal | Omega already provides durable graphs; a second queue would hide the framework's role |
| Postgres for queue, checkpoints and events | Files, SQLite | One transactional store makes resume and reporting simple |
| One issue at a time | Parallel workers | Small reviewable PRs, bounded blast radius; SonarQube analysis time is the bottleneck anyway |
| Read the gate from SonarQube's API | GitHub Checks API | Fine-grained GitHub tokens cannot read Checks; SonarQube's API also lets the crew match the exact commit |
| Tirion run as a subprocess per issue | In-process edits | Every edit goes through Tirion; a fresh process per worktree isolates failures |
| One model for every agent | Different models per role | Simpler cost control and one bake-off decision |
| Approval-only rules | Allow or deny only | Lets the crew do the work on risky rules while keeping a human merge |

## 8. The agents

| Agent | Kind | Input | Output |
|---|---|---|---|
| **Scout** | Code + SonarQube API | Open issues, config, open PR files | Ranked queue in `work_items` |
| **Fixer** | Tirion, headless | Prompt with rule, file, line, message, recipe, gate feedback | File edits in the worktree, a result JSON with tokens and cost |
| **Verifier** | Code | Diff against base, limits | Pass, or a list of reasons; then related test results |
| **Reviewer** | Omega agent on GLM 5, no tools | Diff with 25 lines of context, rule, playbook | A JSON verdict, approve or reject, with a one-sentence reason; anything unparseable or truncated is a reject |
| **Gatekeeper** | Code + GitHub + SonarQube | Branch, commit SHA | PR number; gate result OK, ERROR or timeout; merge or label |
| **Post-merge check** | Code | Updated main branch | ok, reverted, revert_failed or skipped |
| **Night Editor** | Omega agent on GLM 5 | The night's facts from the database | Headline and lessons; a fixed template if the answer fails validation |

## 9. The night loop

```mermaid
flowchart TD
    Start([pnpm crew run]) --> Night{Running night<br/>exists?}
    Night -->|yes| Cont[Continue it: night.continued]
    Night -->|no| New[Start a night: night.started]
    Cont --> Prep
    New --> Prep[Baseline tests, measure debt,<br/>resume interrupted items, scout]
    Prep --> Stop{Stop condition?<br/>STOP file, budget, time, max items}
    Stop -->|yes| Fin([night.finished])
    Stop -->|no| Pick{Queued item and<br/>under 4 PRs this hour?}
    Pick -->|no| Wait[Wait, heartbeat every 5 min]
    Wait --> Stop
    Pick -->|yes| Run[fix-issue workflow for one item]
    Run --> Out{Outcome}
    Out -->|merged| Post[Post-merge full tests,<br/>revert PR on failure]
    Out -->|parked, failed, requeued| Stop
    Post --> Stop
```

With `--until-empty` the loop finishes as soon as the queue is empty instead of waiting. Every outcome is recorded as an event (`item.merged`, `item.parked`, `item.failed`, `item.requeued`).

Stop reasons recorded in the summary: `done`, `stop_file`, `budget`, `time`, `max_items`.

## 10. The fix-issue workflow

Each issue runs as one Omega workflow (`defineWorkflow`, executed by `AgentWorkflowRunner`). Steps are tool steps except `review`, which calls the reviewer agent. Conditional edges choose the next step from the previous step's output; fallback edges catch everything else.

```mermaid
flowchart TB
    input([input]) --> prepare
    prepare --> fix
    fix -->|"status = done"| verify
    fix -.->|fallback| park_fix[park: fix failed]
    verify -->|"ok = true"| review
    verify -.->|fallback| park_verify[park: verify failed]
    review --> decide_review
    decide_review -->|"verdict = approve"| open_pr
    decide_review -.->|fallback| park_review[park: review rejected]
    open_pr --> gate
    gate -->|"result = OK"| merge
    gate -->|"result = ERROR"| requeue
    gate -.->|fallback| park_gate[park: gate timeout]
    merge --> final([final])
    requeue --> final
    park_fix --> final
    park_verify --> final
    park_review --> final
    park_gate --> final
```

| Step | Does | Side effect guarded by |
|---|---|---|
| `prepare` | Creates or reuses the worktree and branch; runs `uv sync --frozen --group test` | Reuses an existing worktree |
| `fix` | Writes the prompt file, runs Tirion, commits the change | Commit only if the diff is non-empty |
| `verify` | Diff guard, then related tests | None (read-only) |
| `review` / `decide_review` | Reviewer agent verdict | None (read-only) |
| `open_pr` | Pushes `night/<issueKey>`, opens the PR | Finds an existing PR for the branch first |
| `gate` | Polls SonarQube every 45 s until the PR is analysed at this SHA, then reads the gate; 20-minute timeout | None (read-only) |
| `merge` | Allowed rule: squash-merge with the expected SHA. Approval-only rule: add `awaiting-approval` label and park | `already_merged` is success; labels are idempotent |
| `requeue` | Saves the failed gate conditions as feedback, increments attempts; parks after 3 | Database update only |
| `park` | Adds `needs-human` label when a PR exists, records the reason | Idempotent label |

## 11. One issue, step by step

```mermaid
sequenceDiagram
    autonumber
    participant N as Night loop
    participant W as Omega workflow
    participant DB as Postgres
    participant T as Tirion
    participant R as Reviewer agent
    participant G as GitHub
    participant S as SonarQube

    N->>W: run(item)
    W->>DB: checkpoint (prepare done)
    W->>T: tirion --prompt @prompt.md --format result-json --prompt-permission-mode fail-on-ask
    T-->>W: edits + result JSON (tokens, cost)
    W->>DB: checkpoint (fix done), tirion.finished
    W->>W: diff guard + related tests
    W->>R: diff with 25 lines of context
    R-->>W: approve
    W->>G: push night/ISSUE, open PR (or find existing)
    W->>DB: checkpoint, pr.opened
    loop every 45 s, up to 20 min
        W->>S: project_pull_requests/list (analysed at this SHA?)
    end
    W->>S: qualitygates/project_status?pullRequest=N
    S-->>W: OK
    W->>G: squash-merge (expected SHA)
    W->>DB: checkpoint (final), item.merged
    N->>N: post-merge full tests on main
```

## 12. Work item lifecycle

```mermaid
stateDiagram-v2
    [*] --> queued: Scout finds an eligible issue
    queued --> in_progress: picked by the night loop
    in_progress --> merged: gate OK, allowed rule
    in_progress --> parked: gate OK, approval-only rule (awaiting approval)
    in_progress --> parked: fix, verify, review or gate timeout failed
    in_progress --> queued: gate ERROR, attempts < 3 (requeued with findings)
    in_progress --> parked: gate ERROR on the 3rd attempt
    in_progress --> failed: unexpected error
    in_progress --> in_progress: crash, then resume from checkpoint
    merged --> [*]
    parked --> [*]: a human merges, closes or fixes it
    failed --> [*]
```

## 13. Crash safety and resume

The hackathon's test: stop the crew in the middle of a job, start it again, and it must carry on from where it stopped.

```mermaid
sequenceDiagram
    participant Op as Operator
    participant C1 as Crew (first process)
    participant DB as Postgres
    participant G as GitHub
    participant C2 as Crew (restarted)

    C1->>G: open PR #7 for night/ISSUE-1
    C1->>DB: checkpoint after open_pr
    C1->>C1: waiting on the quality gate
    Op->>C1: kill -9
    Note over C1: process gone, nothing else saved
    Op->>C2: pnpm crew run
    C2->>DB: latest running night: continue it
    C2->>DB: items in_progress + latest checkpoint
    C2->>C2: runner.resume from after open_pr
    C2->>G: gate, then merge PR #7 (no new PR)
    C2->>DB: item.merged
```

- **Write-through checkpoints.** After every superstep Omega emits `workflow.checkpointed` to `onEvent` and awaits the handler, which writes the checkpoint to Postgres before the next step starts.
- **Same attempt only.** A checkpoint is resumed only if it belongs to the item's current attempt and the run is not finished; a retried issue always starts fresh.
- **Idempotent steps.** The interrupted step runs again, so each side effect looks before it acts: worktree reuse, PR lookup by branch, `already_merged`.
- **Same night.** A restart continues the running night, so the budget, the rate window and the log carry over.
- **Proof without keys.** `pnpm demo:pull-the-plug` uses a local git origin, a file-backed fake GitHub, a fake SonarQube, a deterministic fake Tirion and a scripted Omega model. It kills the crew with `kill -9` while it waits on the gate, restarts it, and checks: the killed job merged, exactly one PR for its branch, the log shows the resume, all three jobs merged, main has three squash commits.

## 14. Safeguards

Before any code was written, the same 5 real issues went to 8 models. Every model made at least one silent bad fix that still passed the tests: swapping md5 for sha256 (breaks a plugin whose server expects md5), deleting a `yield` (turns a generator into a function), Python 3.11-only regex syntax (project supports 3.10), and reporting success without a change. So no single check is trusted.

```mermaid
flowchart TB
    I[Issue] --> A[Rule allowlist<br/>or approval-only]
    A --> P[Fix recipe<br/>in the prompt]
    P --> D[Diff guard]
    D --> T[Related tests]
    T --> R[Reviewer agent<br/>fails closed]
    R --> Q[SonarQube PR gate<br/>exact commit]
    Q --> B[Branch protection<br/>requires the check]
    B --> M[Merge]
    M --> X[Post-merge full tests<br/>revert on failure]
```

| Safeguard | Rule |
|---|---|
| Rule allowlist | Only S4790, S5863, S1845, S1763 merge automatically |
| Approval-only | S8786 (regex backtracking) is fixed and gated, then labelled `awaiting-approval`, never merged by the crew |
| Playbooks | S4790: add `usedforsecurity=False`, never change the algorithm. S1763: replace a bare `yield` after `return` with `yield from ()`. S5863: bind each side to its own variable. S1845: rename only the clashing private member, never parameters or public API. S8786: same matches, same groups, no 3.11-only syntax |
| Diff guard | Rejects: empty diff, > 3 files, > 40 lines, forbidden paths (`.github/**`, lockfiles, `uv.lock`, `pyproject.toml`, `.env*`, `*secret*`), `NOSONAR` / `noqa` / `type: ignore`, missing the target file, removed `yield` |
| Reviewer | Rejects any doubt, truncated diffs and unparseable answers |
| Quality gate | Read only after SonarQube has analysed the pushed SHA |
| Branch protection | Fork `master` requires "SonarCloud Code Analysis", enforced for admins |
| Post-merge | Full suite on main after each merge; revert PR labelled `needs-human` on failure; skipped if the night's baseline was red |
| Limits | Budget per night, 4 PRs per hour, 3 attempts, 30-minute effort ceiling, STOP file, max hours and items |
| Scope | Pushes only `night/*` branches; GitHub token reaches only the fork |

## 15. Data model

```mermaid
erDiagram
    nights ||--o{ work_items : "first queued in"
    nights ||--o{ events : "records"
    work_items ||--o{ checkpoints : "has"
    work_items ||--o{ events : "about"

    nights {
        text id PK "e.g. 2026-12-21-2300"
        timestamp started_at
        timestamp ended_at
        enum status "running, stopped, finished"
    }
    work_items {
        serial id PK
        text issue_key UK "SonarQube issue key"
        text rule
        text file
        int line
        text message
        int effort_min
        enum status "queued, in_progress, merged, parked, failed"
        int attempts
        text branch
        int pr_number
        text park_reason
        text last_feedback "failed gate conditions for the retry"
        text night_id FK
        timestamp updated_at
    }
    checkpoints {
        serial id PK
        int work_item_id FK
        text workflow_run_id
        text phase
        int superstep
        jsonb checkpoint "Omega workflow checkpoint"
        timestamp created_at
    }
    events {
        serial id PK
        text night_id
        int work_item_id
        text kind
        jsonb data
        timestamp at
    }
```

Spend for a night is the sum of `tirion.finished` and `omega.spend` events. Migrations are managed with drizzle-kit and run on every start.

## 16. Events and the run log

Every event is a row in `events` and a line in `runs/<nightId>.jsonl`:

```json
{"level":30,"time":"2026-12-21T11:44:26.333Z","nightId":"2026-12-21-1714","event":"night.started","data":{"budgetUsd":1,"hours":7,"maxItems":3,"maxPrsPerHour":4},"msg":"night.started"}
```

| Event | When | Data |
|---|---|---|
| `night.started` / `night.continued` | Start or restart of a night | budgetUsd, hours, maxItems, maxPrsPerHour |
| `baseline` | Tests on main at night start | ok |
| `debt.measured` | SonarQube debt at the start | debt (minutes) |
| `tirion.finished` | After each Tirion run | status, tokens, cost |
| `omega.spend` | After each item | model spend from the Omega ledger |
| `pr.opened` | A PR is opened | prNumber, branch, title |
| `item.merged` | Gate OK and merged | issueKey, prNumber |
| `item.parked` | Parked or awaiting approval | issueKey, reason, prNumber |
| `item.requeued` | Gate ERROR, will retry | issueKey, attempts, feedback |
| `item.failed` | Unexpected error | issueKey, reason |
| `postmerge` | After a merge | result: ok, reverted, revert_failed, skipped |
| `heartbeat` | Every 5 minutes | elapsedMin, queued, merged, parked, costUsd |
| `night.finished` | End of the night | stoppedBy, debtBefore, debtAfter, totals |

The log also carries workflow messages such as "Worktree prepared", "Fix committed", "Verification passed", "Review decoded", "Branch pushed", "Quality gate result", "Resuming from checkpoint" and "PR merged". Secrets are redacted by Pino.

**Verification.** `pnpm verify:run runs/<night>.jsonl --repo DevJarvis11/streamlink` prints first and last timestamps, span, largest gap and event counts, and checks: span ≥ 6 h, no gap > 15 min, the night was started by the crew, a single night id. With `--repo` it lists the fork's PRs created inside the window, from GitHub's own timestamps. It uses only Node built-ins and needs no keys.

## 17. Integrations

### 17.1 SonarQube Cloud

| Purpose | Endpoint |
|---|---|
| Work queue | `GET api/issues/search` (paged; open issues of the project) |
| Has the PR been analysed at this SHA? | `GET api/project_pull_requests/list` (matches `commit.sha` and `analysisDate`) |
| PR quality gate, and the failed conditions sent back to Tirion on a retry | `GET api/qualitygates/project_status?projectKey=…&pullRequest=N` |
| Debt | `GET api/measures/component` (technical debt in minutes) |

The target fork uses automatic analysis; the free plan analyses PRs that target the main branch, which all crew PRs do. There are no webhooks, so the crew polls every 45 seconds.

### 17.2 GitHub

| Purpose | Endpoint |
|---|---|
| Find PR for a branch | `GET /repos/{o}/{r}/pulls?head={o}:{branch}&state=all` |
| Open PR | `POST /repos/{o}/{r}/pulls` |
| Read PR | `GET /repos/{o}/{r}/pulls/{n}` |
| Squash-merge with expected SHA | `PUT /repos/{o}/{r}/pulls/{n}/merge` |
| Labels | `POST /repos/{o}/{r}/issues/{n}/labels` (`needs-human`, `awaiting-approval`) |
| Files with an open PR | `GET /repos/{o}/{r}/pulls?state=open` and `/pulls/{n}/files` |

Pushes go over HTTPS with a fine-grained token scoped to the fork: Contents, Pull requests and Issues read/write, Commit statuses read, no Workflows.

### 17.3 Tirion

```
tirion --prompt @<prompt file> --cd <worktree> --format result-json \
       --prompt-permission-mode fail-on-ask --access workspace --timeout 900
```

- `fail-on-ask` makes any permission request a failure, so the agent can never wait for a human.
- `GH_TOKEN`, `SONAR_TOKEN` and `DATABASE_URL` are removed from Tirion's environment.
- The result JSON gives outcome, final text, tool calls, token use and estimated cost; exit codes are mapped to done, failed, cancelled or retryable (75: provider connection lost).
- Tirion's provider profile `mantle` points at the Bedrock Mantle endpoint with `wire_api = "chat"`, model profile `glm-5` for build and utility roles, priced at $1.20 / $3.84 per million tokens.

### 17.4 Model

`chatCompletionsModel` from Omega against `https://bedrock-mantle.ap-south-1.api.aws/v1` with the Bedrock API key, model `zai.glm-5`. The model provider is wrapped by `createSpendBudgetedModelProvider` so every agent call is charged to the night's ledger.

## 18. Morning Report

`pnpm crew report` writes `reports/<night>.html` and `.md`, called "The Night Shift Gazette".

| Section | Source |
|---|---|
| Headline and lessons | Night Editor agent, given only the facts below; fixed template on failure |
| Debt before → after | `night.finished`, else `debt.measured` minus merged effort |
| Merged | `item.merged` events of that night, with PR links |
| Ready for your approval | Parked items whose reason starts with "awaiting approval", with PR links |
| Needs your coffee | Other parked and failed items, with reasons |
| What went wrong | Incidents: reverts, failures |
| Cost | Spend against the budget, or "$X spent" without one |

Items are counted by what happened to them that night, so an issue parked tonight and merged tomorrow appears correctly in both reports.

## 19. Mission Control

`pnpm crew dashboard` serves Mission Control on `127.0.0.1:4646` (bound to localhost only). The page is one HTML document with inline CSS and JS, black, graphite and ghost purple, with three tabs.

**Live.** A status headline ("Off duty", "Waiting for SonarQube", "Stopping after this step", "Interrupted"), the pipeline Prepare → Fix → Verify → Review → Pull request → Quality gate → Merge with the active step lit, debt, spend and time against the night's limits, outcome counts, the live feed, the queue and the PRs. Below them, the tail of the night's run log and the proof panel (the `verify:run` checks).

**Controls.** One run at a time, started from the page or from a terminal:

| Control | What it does | Available when |
|---|---|---|
| Start night / Resume night | Runs `pnpm crew run --hours H --budget B` as a detached process (hours 1–12, budget 0.5–20 USD); clears a leftover `STOP` file; console output goes to `runs/console-<time>.log`; "Resume" continues an interrupted night from its last checkpoint | Nothing is running |
| Stop after this step | Writes the `STOP` file; the crew finishes the current step and ends the night as `stopped` | A night is running (either source) |
| Pull the plug | `kill -9` on the crew process (its process group when started from the page, the crew processes found in `/proc` when started in a terminal), for the crash test | A crew process is alive |

A run counts as running when its process is alive or the night is `running` with activity in the last 20 minutes; a `running` night with neither is shown as interrupted. Every POST needs the header `x-mission-control: 1` and, when an Origin is sent, the page's own origin, so another web page cannot trigger a control. Night ids in URLs must match the night id pattern, so no path can be built from user input.

**History.** Totals, a merged-per-night chart, every night (duration, outcomes, debt before and after, spend, stop reason) and every PR, with links to each night's Morning Report, log and proof.

**How it works.** Three interactive demos: PR #3 stepped through all eight stages with its real diff, the five bake-off bad fixes and the check that stops each, and a simulated kill and resume.

| Route | Returns |
|---|---|
| `/` | The page |
| `/api/state` | Current night state as JSON |
| `/api/stream` | Server-sent events: `{ live, control }` every 3 s |
| `/api/control` | Run status: state, source (dashboard or terminal), pids, what is allowed |
| `/api/history` | Nights, totals, PRs, queue |
| `/api/log?night=<id>` | Last lines of `runs/<id>.jsonl`, newest first |
| `/api/proof?night=<id>` | Span, largest gap, events and checks from `scripts/verify-run.mjs` |
| `/api/reports`, `/reports/<id>.html` | Morning Report list and files |
| `POST /api/run/start`, `/stop`, `/kill` | The controls above; 400 bad input, 403 forbidden, 409 not allowed now |

It reads the same Postgres tables and run logs the crew writes, so it can be opened, closed or restarted during a night without touching the agents.

## 20. Configuration

`moonlighter.config.yaml`, validated with Zod at start-up:

| Section | Keys | Current values |
|---|---|---|
| `target` | repoPath, owner, repo, baseBranch, sonarProjectKey, sonarOrganization, worktreeRoot, setupCommand, testCommand | streamlink fork, `master`, `uv sync --frozen --group test`, `uv run --frozen --group test pytest -q -p no:cacheprovider` |
| `rules` | allow, approvalOnly, playbooks | 4 allowed rules, S8786 approval-only, 5 playbooks |
| `limits` | maxFilesPerPr, maxLinesPerPr, maxAttempts, maxEffortMinutes, forbiddenPaths | 3, 40, 3, 30, 6 globs |
| `model` | id, name, baseUrl, inputPerMillionUsd, outputPerMillionUsd | `zai.glm-5`, Mantle URL, 1.2, 3.84 |
| `tirion` | bin, timeoutSec | `tirion`, 900 |
| `polling` | intervalMs, gateTimeoutMs | 45,000, 1,200,000 |

Environment (`.env`): `AWS_BEARER_TOKEN_BEDROCK`, `AWS_REGION`, `SONAR_TOKEN`, `GH_TOKEN`, `DATABASE_URL`.

## 21. Command-line interface

| Command | Does |
|---|---|
| `pnpm crew scout --dry-run` | Shows what would be queued; changes nothing |
| `pnpm crew run [--hours 7] [--budget 10] [--max-items 50] [--until-empty]` | Runs a night |
| `pnpm crew resume` | Finishes interrupted items only |
| `pnpm crew report [--night <id>]` | Writes the Morning Report |
| `pnpm crew dashboard [--port 4646]` | Starts Mission Control |
| `pnpm demo:pull-the-plug` | Keyless crash-and-resume demo |
| `pnpm verify:run <log> [--repo o/r]` | Verifies a run log |
| `touch STOP` | Asks the crew to stop before the next item |

Defaults: 7 hours, $10 budget, 50 items, 4 PRs per hour, heartbeat every 5 minutes.

## 22. Security

| Threat | Control |
|---|---|
| Agent pushes to main | Crew pushes only `night/*`; branch protection requires the SonarQube check, admins included |
| Agent changes CI or dependencies | Forbidden paths in the diff guard; token has no Workflows permission |
| Agent hides a finding | Suppression comments rejected by the diff guard |
| Secret exposure to the coding agent | GitHub, SonarQube and database credentials stripped from Tirion's environment |
| Secret exposure in logs | Pino redaction of token, key and URL fields |
| Token misuse | Fine-grained token for the fork only, short expiry; separate personal accounts |
| Agent blocks on a question | `fail-on-ask` turns any permission request into a failure |
| Prompt injection from code | Reviewer has no tools; it can only approve or reject, and fails closed |

## 23. Cost model

| Item | Figure |
|---|---|
| Model price | $1.20 per million input tokens, $3.84 per million output tokens |
| Typical fix | about $0.09 by Tirion's estimate |
| First live trial | 3 fixes, $0.27 (Tirion's estimate) |
| Nightly budget | Set per run (`--budget`); enforced by the Omega spend ledger, carried across restarts |
| Estimate vs bill | Tirion's estimate prices cached input tokens at the full rate. On 18 Dec it estimated $29 where the AWS bill showed about $8.50, so the ledger over-counts, which errs on the safe side |

## 24. Testing and quality

| Layer | What |
|---|---|
| Unit | Scout selection and ranking, guards, reviewer parsing, editor fallback, budget, config schema, report data and rendering, dashboard state |
| Workflow | Happy path, every park path, requeue, approval-only, resume from a mid-run checkpoint |
| Database | Queries and migrations against the Compose Postgres |
| Integration | SonarQube and GitHub clients against recorded fixtures, Tirion result parsing |
| End to end | `pnpm demo:pull-the-plug` (kill and resume), live trial on the fork |
| Scripts | 20 tests for the run-log verifier |
| CI | GitHub Actions on every push: install, lint, typecheck, tests with coverage, verifier tests, SonarQube Cloud scan |

At the time of writing: **476 tests pass** (435 crew, 12 database, 9 shared, 20 run-log verifier), coverage on new code is about **83%**, and the SonarQube quality gate on `main` is **passing** with A ratings and no bugs or vulnerabilities.

## 25. Deployment and operations

```mermaid
flowchart LR
    subgraph WSL["WSL2 Ubuntu"]
        subgraph tmux
            W1["window night:<br/>pnpm crew run"]
            W2["window dash:<br/>pnpm crew dashboard"]
            W3["window observe:<br/>observe.sh (screenshots)"]
        end
        subgraph Docker
            DB[("moonlighter-db<br/>Postgres 17, port 54329")]
        end
    end
    W1 --> DB
    W2 --> DB
    W3 -->|"http 127.0.0.1:4646"| W2
```

**Runbook**

| Situation | Action |
|---|---|
| Start a night | `docker compose up -d db`, then `pnpm crew run --hours 7 --budget 6` inside tmux, detach |
| Watch | `pnpm crew dashboard`, open `http://127.0.0.1:4646` |
| Stop cleanly | `touch STOP`; the crew stops before the next item |
| Process killed or laptop restarted | `pnpm crew run` again; it continues the same night and resumes in-progress items |
| Morning | `pnpm crew report`; `pnpm verify:run runs/<night>.jsonl --repo DevJarvis11/streamlink` |
| Approval-only PRs | Review PRs labelled `awaiting-approval` on the fork; merge or close |
| Revert happened | Look at the revert PR labelled `needs-human` and the incident in the report |

Machine requirements: Docker, Node ≥ 22.18, pnpm, Python 3.12 with uv, Tirion configured with a provider. During a night: plugged in, sleep off, OS updates paused.

## 26. Model selection

| Model | Result on 5 real issues |
|---|---|
| **GLM 5** | 3 of 5 correct, the most; the only model to solve both the md5 and the unreachable-`yield` issues without breaking behaviour; about 17 s per fix |
| Mistral Large 3, Qwen3 Coder 30B, Qwen3 Coder 480B, MiniMax M2.5, Devstral 2, DeepSeek V3.2, Kimi K2.5 | Fewer correct fixes; each made at least one silent bad fix |

The bake-off cost $2.75. Five issues is a small sample, so the lesson that mattered most was not which model won, but that every model makes silent mistakes, which is what the safeguards in section 14 answer.

## 27. How the project was built

| Day | Work |
|---|---|
| 17 Dec | Tools installed; Bedrock access debugged (a key with an explicit deny policy, replaced); 8-model bake-off; SonarQube Cloud organisation and projects; both candidate forks tested; streamlink chosen; Tirion's paid SonarQube add-on found unavailable |
| 18 Dec | 12-task implementation plan written against Omega's real APIs; Tirion built the monorepo, database, config, integrations, Scout, diff guard and reviewer |
| 19–20 Dec | Paused |
| 21 Dec | Fix-issue workflow with checkpoints and resume, night loop, budget, post-merge revert, pull-the-plug demo, first live trial (3 PRs merged), Morning Report, Mission Control, quality gate green, clearer run log and verifier, approval-only rules |
| 21–22 Dec | Night 1: 11 merges, stopped by budget after 3 h 7 min; attempt pacing and the budget hold added |
| 22 Dec | Night 2: 7-hour unattended run |
| 23 Dec | Demo video and submission |

**Division of labour.** Tirion wrote all application code, in 86 headless runs; every prompt and its outcome is in `docs/tirion/`. Claude Code wrote the plan, the prompts, configuration and documentation, reviewed every diff, ran tests and debugged. Review caught real defects, including a reviewer stub that always fell back, a dashboard serving an unawaited promise, reports classifying items by current status, a hard-coded demo password that failed the gate, and a reviewer that approved removing a `yield`.

## 28. Results

| Measure | Result |
|---|---|
| Live trial | 3 issues, 3 PRs merged on the fork ([#1](https://github.com/DevJarvis11/streamlink/pull/1), [#2](https://github.com/DevJarvis11/streamlink/pull/2), [#3](https://github.com/DevJarvis11/streamlink/pull/3)); debt 675 → 655 minutes; $0.27 |
| Quality gate on this repository | Passing on `main`, coverage on new code about 83% |
| Tests | 476 passing (435 crew, 12 database, 9 shared, 20 run-log verifier) |
| Pull-the-plug | 5 of 5 checks pass |
| Night 1 (21 Dec, 22:34 → 01:42 IST) | 42 Tirion attempts; 13 PRs; 11 merged (#4–#13, #15); 2 awaiting approval (#14, #16); 0 reverts; debt 655 → 645 minutes; 20 diffs rejected by the reviewer, 9 failed attempts; stopped by its $6 budget after 3 h 7 min |
| Night 2 (22 Dec, 10:01 → 17:01 IST) | 7 h 0 min unattended, largest log gap 5 min, `pnpm verify:run` passes; 3 eligible regex issues all parked by the safeguards in the first 3 minutes; then on duty for 7 hours (81 heartbeats, 14 SonarQube scouts); 0 merges, debt held at 645 minutes; $0.63 |

Honest note: PR #1 renamed a constructor keyword argument. Nothing used it, so behaviour did not change, but it was the wrong fix for the rule; the S1845 recipe now forbids renaming parameters.

## 29. Limitations

- Only rules with a dependable recipe merge automatically; regex rewrites need a human merge; insecure-HTTP and random-number rules are not handled.
- One issue at a time and at most 4 PRs per hour limit throughput.
- The free SonarQube Cloud plan has no webhooks, so the crew polls.
- Tirion's in-editor SonarQube checks need a paid subscription and are not used; the crew enforces the PR gate itself.
- Cost figures from Tirion are estimates; the cloud bill is authoritative.
- Runs on one machine; the machine must stay awake.

## 30. Roadmap

Not built. Natural next steps if Moonlighter became a product:

- Install as a GitHub App instead of local tokens and checkouts.
- Lessons memory: save a lesson when a fix fails the gate and inject it into later prompts for that rule.
- Morning Report to Slack or Discord with approve and close actions.
- Several repositories with per-team budgets and parallel workers.
- Promote rules from approval-only to automatic based on their track record.
- Support other analysers that name a rule, file and line and can judge a pull request.

## 31. Glossary

| Term | Meaning |
|---|---|
| Quality gate | SonarQube's pass or fail verdict on new code in a PR |
| Superstep | One round of an Omega workflow in which ready steps run; checkpoints are taken after each |
| Checkpoint | Saved workflow state from which a run can resume |
| Worktree | A separate git working directory for one issue's branch |
| Park | Stop working on an issue and leave it for a human, with a reason |
| Requeue | Put an issue back in the queue with the gate's findings for another attempt |
| Approval-only | A rule the crew fixes and gates but never merges |
| Playbook | The fix recipe for one rule, included in Tirion's prompt |
| Heartbeat | A progress event written every 5 minutes |
| Night | One run of the crew, identified by its start time |
