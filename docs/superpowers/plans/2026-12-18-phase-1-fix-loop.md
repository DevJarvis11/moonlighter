# Phase 1: Foundation + Fix Loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Project rule (overrides the line above): Tirion writes all application code.** Claude Code sends each task to Tirion with the prompt in "How a task is executed", then reviews the diff, runs the tests and commits. Claude Code does not write application code.

**Goal:** A crew that takes real SonarQube issues from the streamlink fork, has Tirion fix each one in its own worktree, checks the fix, opens a PR, waits for the SonarQube PR quality gate, and squash-merges only on a pass. It must survive `kill -9` and resume where it stopped.

**Architecture:** One Omega workflow per issue (`fix-issue`) runs in a plain TypeScript night loop. Scout is a deterministic tool step. Fixer runs Tirion as a child process. Reviewer is an Omega agent step (GLM 5) with no tools. Gatekeeper is a polling tool step. Every `workflow.checkpointed` event is written to Postgres before the next step starts. Every side effect checks remote state first (an idempotency key), so the step that re-runs after a crash does no harm.

**Tech Stack:** Node ≥ 22.18 (ESM), TypeScript strict, pnpm workspaces + Turborepo, `@future-agi/omega-core@1.5.0`, PostgreSQL 17 (Docker Compose), Drizzle ORM + drizzle-kit, Zod, Pino, Vitest, GitHub Actions, SonarQube Cloud (CI-based for this repo).

**Spec:** `~/nightshift/CLAUDE.md`, the handoff. Its "Setup results (17 Dec 2026)" section overrides the plan above it where they differ.

## Global Constraints

- Node `>=22.18`; every package has `"type": "module"`; TypeScript `strict: true`.
- Pin Omega exactly: `@future-agi/omega-core` `1.5.0`. Import from `@future-agi/omega-core` and `@future-agi/omega-core/testing`, never `@omega/*`.
- Model: one provider from `chatCompletionsModel({ id: "glm5", model: "zai.glm-5", baseUrl: "https://bedrock-mantle.ap-south-1.api.aws/v1", apiKey: env.AWS_BEARER_TOKEN_BEDROCK })`. Agents name `model: "glm5"`. Never use the `bedrock:` provider (the key doesn't work on bedrock-runtime).
- Tirion command, always exactly: `tirion --prompt @<promptFile> --cd <worktree> --format result-json --prompt-permission-mode fail-on-ask --access workspace --timeout <sec>`. Never omit `fail-on-ask`: Tirion's default is `allow-and-record`.
- Tirion exit codes: `0` done · `1` failed or refused an ask · `2` bad command · `3` unknown name · `75` provider connection lost, safe to rerun · `130`/`143` cancelled or timed out.
- Branches are `night/<issueKey>`. The crew must refuse to push any branch that doesn't start with `night/`, and must never push `master` or `main`.
- Secrets come only from env: `AWS_BEARER_TOKEN_BEDROCK`, `AWS_REGION`, `SONAR_TOKEN`, `GH_TOKEN`, `DATABASE_URL`. Never log them (Pino `redact`).
- The quality gate is read from SonarQube (`api/qualitygates/project_status?projectKey=…&pullRequest=N`), never from GitHub checks. Fine-grained PATs can't call the Checks API.
- Polling interval 30–60 s with one shared keep-alive HTTP agent (WSL2 has hit socket exhaustion before).
- Fail closed: any unknown, timeout or parse failure means **do not merge**. Park the item (label `needs-human`) or retry.
- Max 3 attempts per issue: the first plus 2 retries after a gate failure.
- No Redis, BullMQ or Temporal: Omega's workflow and checkpoints are the durability layer.
- Event log: one JSON object per line in `runs/<nightId>.jsonl`, mirrored to the `events` table.

## Review Focus

1. **Killed between `git push` and PR creation, or between merge and record.** On resume, `openPr` must find the existing PR for `night/<key>` and `merge` must see the PR is already merged, so there's no duplicate PR and no crash. Tests: Task 5 `openPr is idempotent`; Task 10 `resume after kill does not duplicate side effects`.
2. **The SonarQube PR analysis never arrives**: automatic analysis is slow or skipped. The Gatekeeper must time out (`gateTimeoutMs`, default 20 min) and park, never merge. Test: Task 4 `waitForGate times out to "timeout"`.
3. **Tirion prints no or garbled JSON**: timeout exit 143, connection loss 75, or stdout noise. It must be classified, not thrown. Test: Task 6 `runTirion classifies exit codes and bad JSON`.
4. **The reviewer model wraps JSON in `<think>…</think>` or prose, or returns invalid JSON.** Strip and parse; a parse failure is a rejection. Test: Task 9 `parseReview fails closed`.
5. **Two queued issues in the same file**: the second PR's merge conflicts (HTTP 405/409). Scout skips files that have an open crew PR, and a merge conflict parks the item instead of crashing. Tests: Task 7 `skips files with an open PR`; Task 5 `mergePr maps 405/409 to "conflict"`.

---

## How a task is executed (Claude Code → Tirion)

For each task N, Claude Code writes `.prompts/task-N.md` (gitignored; `.tirion/` is Tirion's protected folder) with this content and runs Tirion from `~/nightshift/moonlighter` with the `.env` loaded:

```text
Implement Task N of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md exactly.
Read "Global Constraints" and "Review Focus" first; they apply to this task.
Follow the steps in order: write the failing test, run it and see it fail, implement, run it and see it pass.
Use exactly the file paths, names and signatures in the task's Interfaces block.
Do not modify files outside the task's Files list. Do not commit. Do not add dependencies beyond those the task names.
Commands you may run: pnpm install, pnpm -w test, pnpm -w lint, pnpm -w typecheck, pnpm --filter <pkg> test, docker compose up -d db.
Work autonomously through every step in this one turn: create the files with your edit tools, run the commands, and fix failures. Do not stop to announce what you will do next, and do not end your turn until the task's tests pass, or until you hit a blocker you cannot resolve (then say exactly what blocked you).
When done, reply with the list of files changed and the final test output.
```

Claude Code then reviews the diff against the task, runs `pnpm -w lint && pnpm -w typecheck && pnpm -w test`, and commits with the task's commit message. A push needs Ankith's approval every time.

## Prerequisites (Ankith, before Task 12)

- [ ] SonarQube Cloud: add `DevJarvis11/moonlighter` to the SonarQube GitHub app's repository access, import it into organization `devjarvis11`, and choose **CI-based analysis** (GitHub Actions). Note the project key (expected `DevJarvis11_moonlighter`).
- [ ] GitHub `moonlighter` repo → Settings → Secrets and variables → Actions → add secret `SONAR_TOKEN`.

Prerequisites (Claude Code, before Task 11): clone the fork to `~/nightshift/work/streamlink` and run `uv sync --group test`. This is a clone, not a pull of Ankith's repos.

---

### Task 1: Monorepo scaffold

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `eslint.config.js`, `vitest.workspace.ts`, `.gitignore`, `.nvmrc` (`22.18`), `.env.example`
- Create: `packages/shared/{package.json,tsconfig.json,src/index.ts,src/index.test.ts}`, `packages/db/package.json`, `apps/crew/package.json` (with `tsconfig.json` each)

**Interfaces:**
- Produces: workspace packages `@moonlighter/shared`, `@moonlighter/db`, `@moonlighter/crew`. Root scripts `lint`, `typecheck`, `test`, `test:coverage` run through Turbo. `.gitignore` covers `node_modules`, `dist`, `.env`, `.prompts/`, `.tirion/`, `coverage`, `runs/*.jsonl.tmp`.

- [ ] **Step 1: Write the failing test** `packages/shared/src/index.test.ts`: `it("exports VERSION", () => expect(VERSION).toBe("0.1.0"))`
- [ ] **Step 2: Run** `pnpm -w test`. Expected: FAIL, `VERSION` not exported.
- [ ] **Step 3: Implement** `export const VERSION = "0.1.0"` and the configs. ESLint flat config with `typescript-eslint` strict. `engines.node: ">=22.18"`. `packageManager` pinned to the installed pnpm 12.x.
- [ ] **Step 4: Run** `pnpm install && pnpm -w lint && pnpm -w typecheck && pnpm -w test`. Expected: all pass.
- [ ] **Step 5: Commit** `chore: scaffold pnpm + turbo monorepo`

### Task 2: Config and logger

**Files:**
- Create: `packages/shared/src/config.ts`, `packages/shared/src/config.test.ts`, `apps/crew/src/core/logger.ts`, `apps/crew/src/core/logger.test.ts`, `moonlighter.config.yaml`
- Dependencies: `zod`, `yaml` (shared); `pino` (crew)

**Interfaces:**
- Produces: `loadConfig(env: NodeJS.ProcessEnv, yamlText: string): Config` and `type Config`. Keys:
  - `target`: `repoPath`, `owner` `"DevJarvis11"`, `repo` `"streamlink"`, `baseBranch` `"master"`, `sonarProjectKey` `"DevJarvis11_streamlink"`, `sonarOrganization` `"devjarvis11"`, `worktreeRoot`, `testCommand` `["uv","run","--frozen","pytest","-q","-p","no:cacheprovider"]`
  - `rules`: `allow: string[]`, `playbooks: Record<string,string>`
  - `limits`: `maxFilesPerPr` 3, `maxLinesPerPr` 40, `maxAttempts` 3, `maxEffortMinutes` 30, `forbiddenPaths: string[]` (globs)
  - `model`: `id` `"glm5"`, `name` `"zai.glm-5"`, `baseUrl`
  - `tirion`: `bin` `"tirion"`, `timeoutSec` 900
  - `polling`: `intervalMs` 45000, `gateTimeoutMs` 1200000
  - `secrets`: `bedrockKey`, `sonarToken`, `ghToken`, `databaseUrl`, taken from env
- Produces: `createLogger(opts: { nightId: string; runsDir: string }): pino.Logger`. It writes JSON lines to stdout and to `runs/<nightId>.jsonl`, with `redact` covering every `secrets.*` path plus `*.token`, `*.apiKey` and `authorization`.
- `moonlighter.config.yaml` initial values:
  - `rules.allow`: `python:S4790`, `python:S5863`, `python:S1845`, `python:S1763`
  - `rules.playbooks`:
    - `python:S4790`: "Keep the same algorithm. Add `usedforsecurity=False` to the hashlib call (e.g. `hashlib.md5(data, usedforsecurity=False)`). Never switch algorithms: the remote side expects the same digest."
    - `python:S1763`: "If the unreachable code is a bare `yield` after `return` that exists to make the function a generator, replace both lines with `yield from ()`."
    - `python:S5863`: "Bind each side to its own variable first; do not change the values being compared."
    - `python:S1845`: "Rename the method (not the constant) and update every call site in the same file."
  - `limits.forbiddenPaths`: `.github/**`, `**/*.lock`, `uv.lock`, `pyproject.toml`, `**/.env*`, `**/*secret*`

- [ ] **Step 1: Write failing tests**
  - `loadConfig parses the repo config`: it loads `moonlighter.config.yaml` with a full env; `config.limits.maxAttempts === 3`.
  - `loadConfig rejects missing GH_TOKEN`: it throws a `ZodError` whose message includes `GH_TOKEN`.
  - `logger redacts secrets`: it logs `{ secrets: { ghToken: "x" } }`; the written line contains `"[Redacted]"` and not `"x"`.
- [ ] **Step 2: Run** `pnpm -w test`. Expected: FAIL.
- [ ] **Step 3: Implement** `loadConfig` (Zod schema; env names `AWS_BEARER_TOKEN_BEDROCK`, `SONAR_TOKEN`, `GH_TOKEN`, `DATABASE_URL`) and `createLogger` (`pino.multistream`).
- [ ] **Step 4: Run** `pnpm -w test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: zod config and pino run logger`

### Task 3: Database

**Files:**
- Create: `docker-compose.yml`, `packages/db/src/schema.ts`, `packages/db/src/client.ts`, `packages/db/src/queries.ts`, `packages/db/src/queries.test.ts`, `packages/db/drizzle.config.ts`, `packages/db/drizzle/*` (generated)
- Dependencies: `drizzle-orm`, `pg`, `drizzle-kit` (dev)

**Interfaces:**
- `docker-compose.yml`: service `db`, image `postgres:17`, `restart: unless-stopped`, named volume, `pg_isready` healthcheck, port `5432`, databases `moonlighter` and `moonlighter_test` (init script).
- Tables:
  - `nights`: `id` text pk, `startedAt`, `endedAt` nullable, `status` `running|stopped|finished`
  - `work_items`: `id` serial, `issueKey` text unique, `rule`, `file`, `line`, `message`, `effortMin`, `status` `queued|in_progress|merged|parked|failed`, `attempts` int default 0, `branch`, `prNumber` nullable, `parkReason` nullable, `lastFeedback` nullable, `nightId`, `updatedAt`
  - `checkpoints`: `id` serial, `workItemId` fk, `workflowRunId`, `phase`, `superstep` int, `checkpoint` jsonb, `createdAt`
  - `events`: `id` serial, `nightId`, `workItemId` nullable, `kind`, `data` jsonb, `at`
- Produces (`queries.ts`, each taking `db` first):
  - `enqueueIssues(db, nightId, issues: SonarIssue[]): Promise<number>`: inserts, skipping existing `issueKey`s
  - `nextQueued(db): Promise<WorkItem | null>`
  - `inProgress(db): Promise<WorkItem[]>`
  - `updateItem(db, id, patch: Partial<WorkItem>): Promise<void>`
  - `saveCheckpoint(db, workItemId, workflowRunId, checkpoint, meta: { phase: string; superstep: number }): Promise<void>` (the caller copies `phase` and `superstep` from the Omega checkpoint)
  - `latestCheckpoint(db, workItemId): Promise<{ workflowRunId: string; checkpoint: unknown } | null>`
  - `recordEvent(db, e): Promise<void>`
  - `startNight(db): Promise<string>`, with id format `YYYY-MM-DD-HHmm`
- `SonarIssue` type lives in `@moonlighter/shared`: `{ key, rule, component, file, line, message, effortMin, severity }`.
- `WorkItem` = `typeof workItems.$inferSelect`, exported from `@moonlighter/db`.

- [ ] **Step 1: Write failing DB tests** (real Postgres from compose, `moonlighter_test`, truncated before each):
  - `enqueueIssues is idempotent`: enqueue the same 2 issues twice and get `2` then `0`.
  - `latestCheckpoint returns the newest`: save superstep 1 and then 2; returns superstep 2.
  - `nextQueued skips non-queued`.
- [ ] **Step 2: Run** `docker compose up -d db && pnpm --filter @moonlighter/db test`. Expected: FAIL.
- [ ] **Step 3: Implement** the schema, `drizzle-kit generate`, a migration runner `migrate(db)` called by the tests' setup, and the queries.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): postgres schema, migrations and queries`

### Task 4: SonarQube client

**Files:**
- Create: `apps/crew/src/integrations/http.ts`, `apps/crew/src/integrations/sonar.ts`, `apps/crew/src/integrations/sonar.test.ts`, `apps/crew/test/fixtures/sonar/*.json` (Claude Code records these from the live API before this task)

**Interfaces:**
- `http.ts`: `sharedAgent` (an undici `Agent` with keep-alive) and `getJson(url, headers, fetchImpl = fetch): Promise<unknown>`. Non-2xx throws `HttpError { status, body }`.
- `sonar.ts`: `createSonar(cfg: Config, fetchImpl = fetch)` returns:
  - `searchIssues(): Promise<SonarIssue[]>`: `api/issues/search`, `componentKeys`, `organization`, `resolved=false`, `ps=500`, all pages. `effort` "20min" → 20, "1h" → 60.
  - `issueStatus(key): Promise<"OPEN"|"CONFIRMED"|"CLOSED"|"RESOLVED"|"REOPENED">`: `api/issues/search?issues=<key>` (closed issues are included); an unknown key throws, never reports CLOSED
  - `prAnalyzed(prNumber, sha): Promise<boolean>`: `api/project_pull_requests/list`; true only when that PR has an `analysisDate` AND `commit.sha === sha` (the commit just pushed). A stale analysis from an earlier attempt must never count.
  - `gateStatus(prNumber): Promise<"OK"|"ERROR"|"NONE">`, with `conditions` for feedback
  - `waitForGate(prNumber, sha, opts: { intervalMs; timeoutMs; sleep?; now? }): Promise<{ result: "OK"|"ERROR"|"timeout"; conditions: unknown[] }>`
  - `debtMinutes(): Promise<number>`: the `sqale_index` measure
- Base URL `https://sonarcloud.io/`, header `Authorization: Bearer <sonarToken>`.

- [ ] **Step 1: Write failing tests** with an injected `fetchImpl` serving the fixtures:
  - `searchIssues pages and maps effort`
  - `waitForGate returns OK once analyzed`
  - `waitForGate ignores an analysis of a different sha`: the fixture PR has sha A; waiting for sha B times out
  - `waitForGate times out to "timeout"`: never analyzed; fake clock; result `timeout`
  - `gateStatus ERROR returns conditions`
- [ ] **Step 2–4:** run, implement, run. Expected: FAIL then PASS.
- [ ] **Step 5: Commit** `feat: sonarqube client with gate polling`

### Task 5: Git and GitHub

**Files:**
- Create: `apps/crew/src/integrations/git.ts`, `git.test.ts`, `apps/crew/src/integrations/github.ts`, `github.test.ts`

**Interfaces:**
- `git.ts`, all through `execFile("git", …)`, never a shell:
  - `ensureWorktree(repoPath, worktreeRoot, issueKey, base): Promise<string>`: reuses an existing worktree or branch `night/<key>`, otherwise creates it from `origin/<base>` after a `git fetch origin <base>`
  - `diffSummary(wt): Promise<{ files: string[]; added: number; removed: number; patch: string }>`: the patch uses `-U25` (25 lines of context). A live test showed GLM 5 misreads 3-line-context diffs (it approved a removed `return` that makes a generator yield `None`); with 25 lines it rejected every behavior-changing bake-off diff.
  - `commitAll(wt, message): Promise<string | null>`: returns the sha, or null when there's nothing to commit
  - `pushBranch(wt, branch, ghToken): Promise<void>`: refuses unless `branch.startsWith("night/")`; pushes over HTTPS with the token in an `http.extraheader`, never in the URL
  - `headSha(wt): Promise<string>`: `git rev-parse HEAD` (after a crash between commit and push, `commitAll` returns null, so the workflow reads the sha it must push and gate on from here)
  - `removeWorktree(repoPath, wt): Promise<void>`
- `github.ts`: `createGitHub(cfg, fetchImpl = fetch)`, REST `https://api.github.com`, bearer `ghToken`:
  - `findPr(branch): Promise<{ number; state; merged } | null>`
  - `openPr({ branch, title, body }): Promise<number>`: `findPr` first, so it's idempotent
  - `mergePr(number, sha): Promise<"merged"|"already_merged"|"conflict"|"not_mergeable">`: `PUT …/merge` with `merge_method: "squash"` and `sha`; 405/409 → `conflict`, 422 → `not_mergeable`
  - `addLabels(number, labels): Promise<void>`
  - `openPrFiles(): Promise<Set<string>>`: files of open PRs whose head starts with `night/`

- [ ] **Step 1: Write failing tests:**
  - `git` (a real temporary repo with a bare origin): `ensureWorktree is idempotent`, `commitAll returns null on empty diff`, `pushBranch refuses master`
  - `github` (fake fetch): `openPr is idempotent`, `mergePr maps 405/409 to "conflict"`, `mergePr treats an already-merged PR as "already_merged"`
- [ ] **Step 2–4:** run, implement, run.
- [ ] **Step 5: Commit** `feat: git worktrees and github client with idempotent PRs`

### Task 6: Tirion runner and prompt

**Files:**
- Create: `apps/crew/src/integrations/tirion.ts`, `tirion.test.ts`, `scripts/fake-tirion` (an executable Node script)

**Interfaces:**
- `buildFixPrompt(issue: SonarIssue, opts: { playbook?: string; feedback?: string; testCommand: string[]; maxFiles: number }): string` must contain, verbatim:
  - the rule, file, line and message
  - the playbook, when there is one
  - the previous gate feedback, when there is any
  - "Make the smallest change that resolves this specific issue without changing behavior."
  - "Do not add suppression comments (NOSONAR, noqa, type: ignore)."
  - the test command
  - "If this issue cannot be fixed without changing behavior, make no change and explain why in one sentence."
- `runTirion({ bin, promptFile, cwd, timeoutSec }): Promise<TirionResult>`, where `TirionResult = { status: "done"|"failed"|"retryable"|"cancelled"|"bad_command"; exitCode: number; finalText: string; inputTokens: number; outputTokens: number; costUsd: number; raw?: unknown }`. It parses stdout as result-json with Zod, takes tokens and cost from `usage.session` (`input_tokens`, `output_tokens`, `estimated_usd_micros` / 1e6; fixtures in `apps/crew/test/fixtures/tirion/`), falls back to the stderr summary line (`/([\d,]+) input and ([\d,]+) output tokens/`, `/\$([\d.]+)/`), and returns `failed` with `finalText: "unparseable result"` on bad JSON. It never throws.
- `scripts/fake-tirion`: reads `--cd` and `--prompt @file`. Env `FAKE_TIRION_MODE=edit|noop|garbage|exit75|hang`. In `edit` mode it appends `# fixed` to the file named in the prompt and prints valid result-json.

- [ ] **Step 1: Write failing tests:**
  - `buildFixPrompt includes playbook and constraints`
  - `runTirion classifies exit codes and bad JSON`: each `FAKE_TIRION_MODE` maps to the right status
  - `runTirion honours timeout`: `hang` with `timeoutSec: 1` gives `cancelled`
- [ ] **Step 2–4:** run, implement, run.
- [ ] **Step 5: Commit** `feat: headless tirion runner and fix prompt`

### Task 7: Scout

**Files:**
- Create: `apps/crew/src/agents/scout.ts`, `scout.test.ts`

**Interfaces:**
- `selectCandidates(issues: SonarIssue[], ctx: { allow: string[]; forbidden: string[]; maxEffortMinutes: number; openPrFiles: Set<string>; known: Set<string> }): SonarIssue[]`. A pure function. It keeps an issue only if its rule is allowed, its file matches no forbidden glob, its effort ≤ max, its file has no open crew PR, and its key isn't known. At most one issue per file per night. Sort: severity `BLOCKER > CRITICAL > MAJOR > MINOR > INFO`, then effort ascending, then key.
- `scout(deps: { sonar; github; db; cfg; nightId; log }): Promise<{ found: number; queued: number }>`: `known` = every issueKey already in `work_items` (`knownKeys(db): Promise<Set<string>>`), and files of items still `queued`/`in_progress` (`activeFiles(db): Promise<Set<string>>`) are added to `openPrFiles`, so a resumed night never queues a second issue for a file. Both queries are added to `packages/db/src/queries.ts` in this task. Globs use Node's built-in `path.matchesGlob`.

- [ ] **Step 1: Write failing tests:** `filters by allowlist and forbidden paths`, `skips files with an open PR`, `one issue per file`, `ranks by severity then effort`
- [ ] **Step 2–4:** run, implement, run.
- [ ] **Step 5: Commit** `feat: scout selects and queues safe issues`

### Task 8: Verify guard

**Files:**
- Create: `apps/crew/src/core/guards.ts`, `guards.test.ts`

**Interfaces:**
- `checkDiff(diff: { files; added; removed; patch }, ctx: { targetFile: string; limits }): { ok: boolean; reasons: string[] }`. Reasons, exact strings:
  - `"empty diff"`
  - `"too many files"`
  - `"too many lines"`
  - `"forbidden path: <p>"`
  - `"suppression comment added"`: an added line matches `/NOSONAR|noqa|type:\s*ignore/`
  - `"target file not changed"`
  - `"yield removed"`: the removed lines contain more `yield` keywords (`/\byield\b/`, outside comments) than the added lines. Removing a `yield` turns a generator into a plain function; a live test showed the reviewer agent can miss this (Mistral's S1763 "fix"), so it is checked deterministically.
- `runTests(wt, testCommand, timeoutMs): Promise<{ passed: boolean; tail: string }>`

- [ ] **Step 1: Write failing tests:** one per reason, plus `accepts a one-line fix in the target file`
- [ ] **Step 2–4:** run, implement, run.
- [ ] **Step 5: Commit** `feat: diff guard and test runner`

### Task 9: Reviewer agent

**Files:**
- Create: `apps/crew/src/agents/reviewer.ts`, `reviewer.test.ts`, `apps/crew/src/integrations/model.ts`

**Interfaces:**
- `model.ts`: `createModelProvider(cfg): ModelProvider` (the `chatCompletionsModel` call from Global Constraints)
- `reviewerSpec(modelId: string)`: an agent spec with `id: "reviewer"`, `tools: []` (strict allowlist, so it can call nothing), and these instructions: judge whether the diff (a) resolves the named SonarQube issue and (b) preserves runtime behavior for every caller. Reply with only JSON `{"verdict":"approve"|"reject","reason":"<one sentence>"}`.
- `parseReview(text: string): { verdict: "approve"|"reject"; reason: string }`: strips `<think>…</think>` and code fences, takes the first `{…}` block and validates it with Zod. Any failure → `{ verdict: "reject", reason: "unparseable review" }`.

- [ ] **Step 1: Write failing tests:**
  - `parseReview fails closed`: inputs are prose, `<think>x</think>{"verdict":"approve","reason":"ok"}`, a fenced block, and `{"verdict":"maybe"}`. Expect reject / approve / approve / reject.
  - `reviewer agent offers no tools`: run it in a workflow agent step with `scriptedModel` from `@future-agi/omega-core/testing`; the recorded request's `tools` is empty.
- [ ] **Step 2–4:** run, implement, run.
- [ ] **Step 5: Commit** `feat: behavior reviewer agent (fails closed)`

### Task 10: fix-issue workflow, checkpoints and resume

**Files:**
- Create: `apps/crew/src/workflows/fix-issue.ts`, `fix-issue.test.ts`, `apps/crew/src/workflows/tools.ts`, `apps/crew/src/workflows/runner.ts`, `apps/crew/test/kill-resume.child.ts`

**Interfaces:**
- `tools.ts`: `createFixTools(deps)` returns Omega `tool()`s. Each re-checks remote state first, so it's idempotent:
  - `prepare`: ensures the worktree and returns `{ worktree }`
  - `fix`: writes the prompt file, runs Tirion, commits with message `fix(<rule>): <message> [moonlighter <issueKey> attempt <attempts+1>]`, and returns `{ status, sha, tokens }`. Idempotency key = that attempt marker: if the branch HEAD commit message already contains this attempt's marker, it skips Tirion and returns the existing sha. (A requeued item has a higher attempt number, so Tirion runs again with the gate feedback.)
  - `verify`: `checkDiff` + `runTests`, returns `{ ok, reasons }`
  - `open_pr`: push + `openPr`, returns `{ prNumber }`
  - `gate`: `waitForGate`, returns `{ result }`
  - `merge`: `mergePr` (`already_merged` counts as success)
  - `park`: label `needs-human` + `updateItem(status: "parked", parkReason)`
  - `requeue`: increments `attempts`, stores the gate conditions in `lastFeedback`, sets status `queued`, or parks when `attempts + 1 >= maxAttempts`
- `fixIssueWorkflow(modelId)`: `defineWorkflow({ id: "fix-issue", steps, edges })`:
  - steps: `input → prepare → fix → verify → review (agentStep reviewer, tools: []) → decide_review → open_pr → gate → merge → final`
  - branch edges:
    - `fix` with `output.content.status` ≠ `"done"` → `park`
    - `verify` with `output.content.ok` false → `park`
    - `decide_review` with `output.content.verdict` `"reject"` → `park`
    - `gate` with result `"ERROR"` → `requeue`; `"timeout"` → `park`
  - `park` and `requeue` both lead to `final`
  - The decision on `review` comes from a tool step `decide_review` that runs `parseReview`, because conditions can't pattern-match.
- `runner.ts`:
  - `runItem(item, deps)` builds `OmegaRuntime` + `AgentWorkflowRunner` with `onEvent` that, for `workflow.checkpointed`, awaits `saveCheckpoint` before returning (write-through)
  - `resumeOrRun(item, deps)`: if `latestCheckpoint` exists AND belongs to the current attempt (input `attempt` equals `item.attempts`) AND its phase is not terminal (`finished`/`failed`), call `runner.resume(workflow, { input: checkpoint.state.input }, { checkpoint })`; otherwise start a fresh `runner.run` (a requeued item never resumes its previous attempt's finished run)

- [ ] **Step 1: Write failing tests** (scripted model, fake-tirion, fake Sonar and GitHub, real Postgres):
  - `happy path merges and records`: status becomes `merged`; one PR; merge called once
  - `gate ERROR requeues with feedback, third failure parks`
  - `reviewer reject parks without opening a PR`
  - `resume after kill does not duplicate side effects`: a child process runs `runItem` with a gate that hangs; the parent waits for `prNumber` in the DB, sends `SIGKILL`, then calls `resumeOrRun`. Expect exactly one PR created, one merge, and a resumed run that starts at `gate`.
- [ ] **Step 2–4:** run, implement, run.
- [ ] **Step 5: Commit** `feat: checkpointed fix-issue workflow with crash-safe resume`

### Task 11: Night loop CLI and live trial

**Files:**
- Create: `apps/crew/src/main.ts`, `apps/crew/src/night.ts`, `night.test.ts`; root script `"crew": "node --env-file=.env apps/crew/dist/main.js"`

**Interfaces:**
- CLI: `pnpm crew run [--max-items N]`, `pnpm crew resume`, `pnpm crew scout --dry-run` (prints candidates and writes nothing)
- `runNight(deps, { maxItems }): Promise<NightSummary>`:
  - first resumes every `inProgress` item
  - then `scout`
  - then processes `nextQueued` one at a time until `maxItems` is reached or the queue is empty
  - after each merge: `git fetch`, then records `sonar.debtMinutes()` and the event
- `NightSummary`: `{ nightId, merged, parked, failed, requeued, tokens, debtBefore, debtAfter }`

- [ ] **Step 1: Write failing test:** `runNight resumes in-progress before scouting` (fakes; check call order)
- [ ] **Step 2–4:** run, implement, run.
- [ ] **Step 5: Commit** `feat: night loop cli`
- [ ] **Step 6 (Claude Code, live; ask Ankith first, since the crew pushes to the fork):** run `pnpm crew scout --dry-run`, then `pnpm crew run --max-items 3`. Expected: 3 PRs on `DevJarvis11/streamlink`, each squash-merged after a SonarQube `OK`, with each target issue's status `CLOSED` after master's re-analysis. Commit the run log `runs/<nightId>.jsonl`.

### Task 12: CI and SonarQube for moonlighter

**Files:**
- Create: `.github/workflows/ci.yml`, `sonar-project.properties`, `README.md` (minimum: what it is, setup, how to run; Claude Code writes the prose)

**Interfaces:**
- `ci.yml`, on push to `main` and on PRs:
  - a Postgres 17 service
  - `pnpm install --frozen-lockfile`, `lint`, `typecheck`, `test:coverage` (lcov)
  - `SonarSource/sonarqube-scan-action` with `SONAR_TOKEN`
- `sonar-project.properties`: `sonar.projectKey=DevJarvis11_moonlighter`, `sonar.organization=devjarvis11`, sources `apps,packages`, tests `**/*.test.ts`, `sonar.javascript.lcov.reportPaths` pointing to each package's `coverage/lcov.info`, exclusions `**/drizzle/**,scripts/**`

- [ ] **Step 1:** Validate with `actionlint` if it's available; otherwise review by hand.
- [ ] **Step 2 (Claude Code, ask Ankith before pushing):** push `main`. Expected: CI green and the SonarQube quality gate `OK` on `main`.
- [ ] **Step 3: Commit** `ci: lint, test, coverage and sonarqube scan`

---

## Phase 1 done when

- Unit and database tests pass locally and in CI, and the moonlighter quality gate passes on `main`.
- 3 real PRs merged in `DevJarvis11/streamlink` by the crew, with their run log in `runs/`.
- The kill/resume test (Task 10) passes.

## Left for Phase 2 (not in this plan)

STOP file, nightly $ budget (`OmegaSpendBudgetLedger`), PRs/hour limit, scheduler, post-merge full tests + auto-revert, post-merge fix confirmation (after `master` is re-analyzed, `issueStatus(issueKey)` must be `CLOSED`; PR analyses report only new issues, so this cannot be checked before merge; a still-open issue becomes a Morning Report finding and a lesson), Morning Report, `pnpm demo:pull-the-plug`, a wider rule allowlist (decide from the trial), lessons memory, and running Tirion via `SubagentSupervisor`.
