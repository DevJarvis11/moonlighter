import { promisify } from "node:util";
import { execFile as execFileCb } from "node:child_process";
import type { Config } from "@moonlighter/shared";
import type { WorkItem } from "@moonlighter/db";
import type { Logger } from "pino";
import type { GitHubClient } from "../integrations/github.js";
import type { SonarClient } from "../integrations/sonar.js";
import { runTests } from "../core/guards.js";
import { ensureWorktree } from "../integrations/git.js";

const execFile = promisify(execFileCb);

export interface Git {
  pushBranch(wt: string, branch: string, ghToken: string): Promise<void>;
  headSha(wt: string): Promise<string>;
}

export interface PostMergeDeps {
  cfg: Config;
  github: GitHubClient;
  sonar: SonarClient;
  git: Git;
  log: Logger;
  ghToken: string;
  recordEvent: (kind: string, data: unknown, workItemId?: number | null) => Promise<void>;
}

export type PostMergeResult = "ok" | "reverted" | "revert_failed" | "skipped";

/**
 * Run baseline tests at night start.
 * Returns true if the baseline is green.
 */
export async function baselineGreen(deps: PostMergeDeps): Promise<boolean> {
  const { cfg, log, recordEvent } = deps;
  const { repoPath, baseBranch, testCommand } = cfg.target;

  try {
    await execFile("git", ["fetch", "origin", baseBranch], { cwd: repoPath });
    await execFile("git", ["checkout", "-q", baseBranch], { cwd: repoPath });
    await execFile("git", ["merge", "--ff-only", `origin/${baseBranch}`], { cwd: repoPath });

    const result = await runTests(repoPath, testCommand, 20 * 60 * 1000);
    await recordEvent("baseline", { ok: result.passed });

    return result.passed;
  } catch (err: unknown) {
    log.error({ err }, "Failed to check baseline");
    await recordEvent("baseline", { ok: false });
    return false;
  }
}

/**
 * Run post-merge check after a merged item.
 * Returns "ok" if tests pass, "reverted" if reverted, "revert_failed" if revert failed, "skipped" if baseline was red.
 */
export async function postMergeCheck(
  deps: PostMergeDeps,
  item: WorkItem,
  baselineOk: boolean
): Promise<PostMergeResult> {
  const { cfg, github, sonar, git, log, ghToken, recordEvent } = deps;
  const { repoPath, baseBranch, testCommand, worktreeRoot } = cfg.target;

  // Skip if baseline was red
  if (!baselineOk) {
    log.warn({ issueKey: item.issueKey }, "Skipping post-merge check on red baseline");
    return "skipped";
  }

  try {
    // Update repo to origin/base
    await execFile("git", ["fetch", "origin", baseBranch], { cwd: repoPath });
    await execFile("git", ["checkout", "-q", baseBranch], { cwd: repoPath });
    await execFile("git", ["merge", "--ff-only", `origin/${baseBranch}`], { cwd: repoPath });

    // Run tests
    const result = await runTests(repoPath, testCommand, 20 * 60 * 1000);
    if (result.passed) {
      return "ok";
    }

    // Find the squash commit
    const { stdout: sha } = await execFile(
      "git",
      ["log", `origin/${baseBranch}`, "-n", "1", "--format=%H", "--grep", `(#${String(item.prNumber ?? "")})`, "--fixed-strings"],
      { cwd: repoPath }
    );
    if (!sha.trim()) {
      log.error({ issueKey: item.issueKey, prNumber: item.prNumber }, "Failed to find squash commit");
      return "revert_failed";
    }

    // Create branch name - remove night/ prefix if present for revert
    const issueKeyClean = item.issueKey.replace(/^night\//, '');
    const branch = `night/revert-${issueKeyClean}`;
    const worktreePath = await ensureWorktree(repoPath, worktreeRoot, `revert-${issueKeyClean}`, baseBranch);

    // Check if PR already exists
    const existingPr = await github.findPr(branch).catch(() => null);

    let revertPrNumber: number;
    if (existingPr) {
      revertPrNumber = existingPr.number;
    } else {
      // Check if the worktree already has the revert commit (idempotency after crash)
      const { stdout: headSubject } = await execFile(
        "git",
        ["log", "-1", "--format=%s"],
        { cwd: worktreePath }
      );
      const alreadyReverted = headSubject.trim().startsWith("Revert \"");

      if (!alreadyReverted) {
        // Revert the commit
        await execFile("git", ["revert", "--no-edit", sha.trim()], { cwd: worktreePath });
      }
      await git.pushBranch(worktreePath, branch, ghToken);

      // Open PR
      revertPrNumber = await github.openPr({
        branch,
        title: `Revert: ${item.issueKey} (post-merge tests failed)`,
        body: result.tail,
      });

      // Add labels
      await github.addLabels(revertPrNumber, ["needs-human", "moonlighter-revert"]);
    }

    // Wait for gate and merge
    const headShaResult = await git.headSha(worktreePath);
    const gateResult = await sonar.waitForGate(revertPrNumber, headShaResult, {
      intervalMs: cfg.polling.intervalMs,
      timeoutMs: cfg.polling.gateTimeoutMs,
    });

    if (gateResult.result === "OK") {
      await github.mergePr(revertPrNumber, headShaResult);
    }

    // Record incident
    await recordEvent("incident.post_merge_failed", {
      issueKey: item.issueKey,
      prNumber: item.prNumber,
      revertPr: revertPrNumber,
      testsTail: result.tail,
    }, item.id);

    return "reverted";
  } catch (err: unknown) {
    log.error({ err, issueKey: item.issueKey }, "Post-merge check failed");
    return "revert_failed";
  }
}
