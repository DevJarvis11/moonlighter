import { tool } from "@future-agi/omega-core";
import type { Config } from "@moonlighter/shared";
import type { WorkItem, Db } from "@moonlighter/db";
import type { SonarClient } from "../integrations/sonar.js";
import type { GitHubClient } from "../integrations/github.js";
import type { Logger } from "pino";
import type { ModelProvider } from "@future-agi/omega-core";
import { ensureWorktree, headSha, commitAll, pushBranch, headMessage, diffAgainstBase } from "../integrations/git.js";
import { buildFixPrompt, runTirion } from "../integrations/tirion.js";
import { checkDiff, runTests } from "../core/guards.js";
import { buildReviewInput } from "../agents/reviewer.js";
import { join } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import * as queries from "@moonlighter/db";

const execFileAsync = promisify(execFile);

/**
 * The store interface for the fix-issue workflow.
 * Wraps @moonlighter/db queries with dependency injection.
 */
export interface FixStore {
  updateItem(id: number, patch: Partial<WorkItem>): Promise<void>;
  saveCheckpoint(
    workItemId: number,
    workflowRunId: string,
    checkpoint: unknown,
    meta: { phase: string; superstep: number }
  ): Promise<void>;
  latestCheckpoint(
    workItemId: number
  ): Promise<{ workflowRunId: string; checkpoint: unknown } | null>;
}

/**
 * Create a FixStore that wraps the database queries.
 */
export function createDbStore(db: Db): FixStore {
  return {
    async updateItem(id, patch) {
      await queries.updateItem(db, id, patch);
    },
    async saveCheckpoint(workItemId, workflowRunId, checkpoint, meta) {
      await queries.saveCheckpoint(db, workItemId, workflowRunId, checkpoint, meta);
    },
    async latestCheckpoint(workItemId) {
      return queries.latestCheckpoint(db, workItemId);
    },
  };
}

/**
 * Dependencies for the fix-issue workflow tools.
 */
export interface FixDeps {
  cfg: Config;
  sonar: Pick<SonarClient, "waitForGate">;
  github: Pick<GitHubClient, "openPr" | "mergePr" | "addLabels">;
  git: {
    ensureWorktree: typeof ensureWorktree;
    headSha: typeof headSha;
    commitAll: typeof commitAll;
    pushBranch: typeof pushBranch;
    headMessage: typeof headMessage;
    diffAgainstBase: typeof diffAgainstBase;
  };
  runTirion: typeof runTirion;
  runTests: typeof runTests;
  store: FixStore;
  model: ModelProvider;
  log: Logger;
  promptDir: string;
}

/**
 * Create the fix-issue workflow tools.
 * Each tool closes over deps and the work item.
 * Each tool is idempotent - it checks remote state first.
 */
export function createFixTools(deps: FixDeps, item: WorkItem) {
  const { cfg, sonar, github, git, runTirion: runTirionFn, store, log, promptDir } = deps;
  const issueKey = item.issueKey;
  const branch = `night/${issueKey}`;

  // Helper to get the worktree path
  const getWorktree = () =>
    git.ensureWorktree(
      cfg.target.repoPath,
      cfg.target.worktreeRoot,
      issueKey,
      cfg.target.baseBranch
    );

  // prepare: ensure worktree and update status
  const prepare = tool({
    name: "prepare",
    description: "Prepare the worktree for the fix.",
    inputSchema: {},
    execute: async () => {
      const worktree = await getWorktree();
      
      // Run setup command if configured (e.g., uv sync for Python env)
      if (cfg.target.setupCommand) {
        log.info({ issueKey, cmd: cfg.target.setupCommand }, "Running setup command");
        try {
          await execFileAsync(cfg.target.setupCommand[0], cfg.target.setupCommand.slice(1), {
            cwd: worktree,
            timeout: 10 * 60 * 1000, // 10 minutes
          });
        } catch (err) {
          const error = err as { stderr?: string; message?: string };
          const stderr = error.stderr ?? error.message ?? "";
          const lastLines = stderr.split("\n").slice(-20).join("\n");
          throw new Error(`Setup command failed: ${lastLines}`);
        }
        log.info({ issueKey }, "Setup command completed");
      }
      
      await store.updateItem(item.id, { status: "in_progress", branch });
      log.info({ worktree, issueKey }, "Worktree prepared");
      return { worktree };
    },
  });

  // fix: write prompt, run Tirion, commit
  const fix = tool({
    name: "fix",
    description: "Run Tirion to fix the issue.",
    inputSchema: {},
    execute: async () => {
      const worktree = await getWorktree();
      const attempt = item.attempts + 1;
      const marker = `[moonlighter ${issueKey} attempt ${String(attempt)}]`;

      // Check idempotency: if HEAD commit message contains the marker, skip
      const headMsg = await git.headMessage(worktree);
      if (headMsg.includes(marker)) {
        log.info({ issueKey, attempt }, "Fix already applied, skipping Tirion");
        const sha = await git.headSha(worktree);
        return { status: "done", sha, costUsd: 0, reason: "" };
      }

      // Build the prompt
      const playbook = cfg.rules.playbooks[item.rule];
      const prompt = buildFixPrompt(
        {
          key: issueKey,
          rule: item.rule,
          component: item.file,
          file: item.file,
          line: item.line,
          message: item.message,
          effortMin: item.effortMin,
          severity: "MAJOR",
        },
        {
          playbook,
          feedback: item.lastFeedback ?? undefined,
          testCommand: cfg.target.testCommand,
          maxFiles: cfg.limits.maxFilesPerPr,
        }
      );

      // Write the prompt file (ensure directory exists)
      const promptFile = join(promptDir, `${issueKey}-a${String(attempt)}.md`);
      await mkdir(promptDir, { recursive: true });
      await writeFile(promptFile, prompt, "utf-8");

      // Run Tirion
      const result = await runTirionFn({
        bin: cfg.tirion.bin,
        promptFile,
        cwd: worktree,
        timeoutSec: cfg.tirion.timeoutSec,
      });

      if (result.status !== "done") {
        const reason = result.finalText.slice(0, 300) || "unknown";
        log.warn({ issueKey, attempt, status: result.status, reason }, "Tirion failed");
        return { status: result.status, reason, sha: "", costUsd: 0 };
      }

      // Commit
      const commitMsg = `fix(${item.rule}): ${item.message} ${marker}`;
      const sha = await git.commitAll(worktree, commitMsg);

      if (sha === null) {
        log.info({ issueKey, attempt }, "Empty diff, nothing to commit");
        return { status: "empty", reason: "empty diff", sha: "", costUsd: 0 };
      }

      log.info({ issueKey, attempt, sha }, "Fix committed");
      return {
        status: "done",
        sha,
        costUsd: result.costUsd,
        reason: "",
      };
    },
  });

  // verify: check diff and run tests
  const verify = tool({
    name: "verify",
    description: "Verify the fix passes guards and tests.",
    inputSchema: {},
    execute: async () => {
      const worktree = await getWorktree();

      // Get diff against base
      const diff = await git.diffAgainstBase(worktree, cfg.target.baseBranch);

      // Run checkDiff
      const checkResult = checkDiff(diff, {
        targetFile: item.file,
        limits: cfg.limits,
      });

      if (!checkResult.ok) {
        log.warn({ issueKey, reasons: checkResult.reasons }, "Diff check failed");
        return { ok: false, reasons: checkResult.reasons, reviewInput: "" };
      }

      // Run tests
      const testResult = await deps.runTests(
        worktree,
        cfg.target.testCommand,
        15 * 60 * 1000 // 15 minutes
      );

      if (!testResult.passed) {
        log.warn({ issueKey, tail: testResult.tail.slice(0, 200) }, "Tests failed");
        return { ok: false, reasons: ["tests failed"], reviewInput: "" };
      }

      // Build review input
      const playbook = cfg.rules.playbooks[item.rule];
      const reviewInput = buildReviewInput(
        {
          key: issueKey,
          rule: item.rule,
          component: item.file,
          file: item.file,
          line: item.line,
          message: item.message,
          effortMin: item.effortMin,
          severity: "MAJOR",
        },
        diff.patch,
        playbook
      );

      log.info({ issueKey }, "Verification passed");
      return { ok: true, reviewInput, reasons: [] };
    },
  });

  // decide_review: parse review JSON
  const decide_review = tool({
    name: "decide_review",
    description: "Parse the reviewer output.",
    inputSchema: {
      text: "string",
    },
    execute: async (input: { text: string }) => {
      const { parseReview } = await import("../agents/reviewer.js");
      const result = parseReview(input.text);
      log.info({ issueKey, verdict: result.verdict }, "Review decoded");
      return { verdict: result.verdict, reason: result.reason };
    },
  });

  // open_pr: push and open PR
  const open_pr = tool({
    name: "open_pr",
    description: "Push the branch and open a pull request.",
    inputSchema: {},
    execute: async () => {
      const worktree = await getWorktree();
      const sha = await git.headSha(worktree);

      // Push the branch
      await git.pushBranch(worktree, branch, cfg.secrets.ghToken);
      log.info({ issueKey, branch }, "Branch pushed");

      // Open PR (idempotent - findPr first)
      const prNumber = await github.openPr({
        branch,
        title: `fix(${item.rule}): ${item.message}`,
        body: `Fixes ${item.rule} issue at ${item.file}:${String(item.line)}: ${item.message}\n\nFixed by Tirion; reviewed by the Moonlighter crew.`,
      });

      await store.updateItem(item.id, { prNumber });
      log.info({ issueKey, prNumber }, "PR opened");
      return { prNumber, sha };
    },
  });

  // gate: wait for SonarQube quality gate
  const gate = tool({
    name: "gate",
    description: "Wait for the SonarQube quality gate.",
    inputSchema: {
      sha: "string",
      prNumber: "number",
    },
    execute: async (input: { sha: string; prNumber: number }) => {
      const result = await sonar.waitForGate(input.prNumber, input.sha, {
        intervalMs: cfg.polling.intervalMs,
        timeoutMs: cfg.polling.gateTimeoutMs,
      });

      const feedback =
        result.result === "ERROR"
          ? JSON.stringify(result.conditions).slice(0, 2000)
          : "";

      log.info({ issueKey, result: result.result }, "Quality gate result");
      return { result: result.result, feedback };
    },
  });

  // merge: merge the PR
  const merge = tool({
    name: "merge",
    description: "Merge the pull request.",
    inputSchema: {
      sha: "string",
      prNumber: "number",
    },
    execute: async (input: { sha: string; prNumber: number }) => {
      // Check if this is an approval-only rule
      if (cfg.rules.approvalOnly.includes(item.rule)) {
        await github.addLabels(input.prNumber, ["awaiting-approval"]);
        await store.updateItem(item.id, {
          status: "parked",
          parkReason: `awaiting approval: quality gate passed, PR #${String(input.prNumber)}`,
        });
        log.info({ issueKey, prNumber: input.prNumber }, "Awaiting human approval");
        return { merged: false, awaitingApproval: true };
      }

      const result = await github.mergePr(input.prNumber, input.sha);

      if (result === "merged" || result === "already_merged") {
        await store.updateItem(item.id, { status: "merged" });
        log.info({ issueKey, prNumber: input.prNumber, result }, "PR merged");
        return { merged: true, awaitingApproval: false };
      }

      // Conflict or not mergeable
      await github.addLabels(input.prNumber, ["needs-human"]);
      await store.updateItem(item.id, {
        status: "parked",
        parkReason: `merge ${result}`,
      });
      log.warn({ issueKey, prNumber: input.prNumber, result }, "PR not merged");
      return { merged: false, awaitingApproval: false };
    },
  });

  // park: label and update status
  const park = tool({
    name: "park",
    description: "Park the item for human review.",
    inputSchema: {
      reason: "string",
    },
    execute: async (input: { reason: string }) => {
      if (item.prNumber) {
        await github.addLabels(item.prNumber, ["needs-human"]);
      }
      await store.updateItem(item.id, { status: "parked", parkReason: input.reason });
      log.info({ issueKey, reason: input.reason }, "Item parked");
      return { parked: true };
    },
  });

  // requeue: update attempts and feedback, or park
  const requeue = tool({
    name: "requeue",
    description: "Requeue the item for another attempt.",
    inputSchema: {
      feedback: "string",
    },
    execute: async (input: { feedback: string }) => {
      const attempts = item.attempts + 1;
      if (attempts >= cfg.limits.maxAttempts) {
        // Park instead
        const reason = `gate failed ${String(attempts)} times`;
        if (item.prNumber) {
          await github.addLabels(item.prNumber, ["needs-human"]);
        }
        await store.updateItem(item.id, { status: "parked", parkReason: reason });
        log.info({ issueKey, attempts }, "Max attempts reached, parking");
        return { parked: true, requeued: false };
      }

      await store.updateItem(item.id, {
        status: "queued",
        attempts,
        lastFeedback: input.feedback,
      });
      log.info({ issueKey, attempts }, "Item requeued");
      return { requeued: true, parked: false };
    },
  });

  return {
    prepare,
    fix,
    verify,
    decide_review,
    open_pr,
    gate,
    merge,
    park,
    requeue,
  };
}
