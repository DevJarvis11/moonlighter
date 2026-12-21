import { promisify } from "node:util";
import { execFile as execFileCb } from "node:child_process";
import { join } from "node:path";
import { mkdir, rm } from "node:fs/promises";

const execFile = promisify(execFileCb);

/**
 * Run a git command in a given working directory.
 * All git commands use execFile with args array (never shell).
 */
async function git(cwd: string, args: string[], env?: NodeJS.ProcessEnv): Promise<string> {
  const { stdout } = await execFile("git", args, { cwd, env });
  return stdout.trim();
}

/**
 * Ensure a worktree exists at <worktreeRoot>/<issueKey> on branch night/<issueKey>.
 * Reuses existing worktree or branch, or creates a new one from origin/<base>.
 */
export async function ensureWorktree(
  repoPath: string,
  worktreeRoot: string,
  issueKey: string,
  base: string
): Promise<string> {
  const worktreePath = join(worktreeRoot, issueKey);
  const branch = `night/${issueKey}`;

  // Check if path is already a worktree using porcelain format for exact matching
  const worktreesOutput = await git(repoPath, ["worktree", "list", "--porcelain"]);
  const worktreePaths = worktreesOutput
    .split("\n")
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.substring("worktree ".length));

  if (worktreePaths.includes(worktreePath)) {
    return worktreePath;
  }

  // Ensure worktree root exists
  await mkdir(worktreeRoot, { recursive: true });

  // Check if branch exists
  const branches = await git(repoPath, ["branch", "--list", branch]);

  if (branches.includes(branch)) {
    // Branch exists, create worktree from it
    await git(repoPath, ["worktree", "add", worktreePath, branch]);
  } else {
    // Fetch base and create worktree from origin/base
    await git(repoPath, ["fetch", "origin", base]);
    await git(repoPath, ["worktree", "add", "-b", branch, worktreePath, `origin/${base}`]);
  }

  return worktreePath;
}

/**
 * Compute diff summary: files changed, lines added/removed, and the patch text.
 * Stages all changes first (including untracked files), then uses --cached flags.
 * Binary files show "-" in numstat and are counted as files with 0 lines.
 */
export async function diffSummary(
  wt: string
): Promise<{ files: string[]; added: number; removed: number; patch: string }> {
  // Stage all changes (including untracked files) so they appear in the diff
  await git(wt, ["add", "-A"]);

  // Get numstat for added/removed counts from staged changes
  const numstat = await git(wt, ["diff", "--cached", "--numstat"]);

  let added = 0;
  let removed = 0;
  const files: string[] = [];

  for (const line of numstat.split("\n")) {
    if (!line.trim()) continue;
    const parts = line.split("\t");
    if (parts.length >= 3) {
      const a = parts[0] === "-" ? 0 : parseInt(parts[0], 10);
      const r = parts[1] === "-" ? 0 : parseInt(parts[1], 10);
      if (!isNaN(a)) added += a;
      if (!isNaN(r)) removed += r;
      files.push(parts[2]);
    }
  }

  // Get the patch from staged changes with 25 lines of context
  // GLM 5 misreads 3-line-context diffs; with 25 lines it rejected every behavior-changing bake-off diff.
  const patch = await git(wt, ["diff", "--cached", "-U25"]);

  return { files, added, removed, patch };
}

/**
 * Stage all changes and commit.
 * Returns null when there's nothing to commit, otherwise returns the commit SHA.
 */
export async function commitAll(wt: string, message: string): Promise<string | null> {
  // Check if there's anything to commit
  const status = await git(wt, ["status", "--porcelain"]);
  if (!status.trim()) {
    return null;
  }

  // Stage all changes
  await git(wt, ["add", "-A"]);

  // Commit
  await git(wt, ["commit", "-m", message]);

  // Return the SHA
  return headSha(wt);
}

/**
 * Push a branch to origin.
 * Refuses to push non-night/ branches (security requirement).
 * Uses http.extraheader for auth, never the URL.
 */
export async function pushBranch(wt: string, branch: string, ghToken: string): Promise<void> {
  // Security: refuse non-night/ branches
  if (!branch.startsWith("night/")) {
    throw new Error(`Refusing to push branch "${branch}": must start with "night/"`);
  }

  // Encode the token as basic auth: base64("x-access-token:" + ghToken)
  const credentials = Buffer.from(`x-access-token:${ghToken}`).toString("base64");

  // Push using http.extraheader via environment variables (never -c or URL)
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${credentials}`,
    GIT_CONFIG_KEY_1: "credential.helper",
    GIT_CONFIG_VALUE_1: "",
    GIT_TERMINAL_PROMPT: "0",
  };

  await git(wt, ["push", "origin", `HEAD:refs/heads/${branch}`], env);
}

/**
 * Get the SHA of HEAD.
 * Used to read the sha after a commit (e.g., crash between commit and push).
 */
export async function headSha(wt: string): Promise<string> {
  return git(wt, ["rev-parse", "HEAD"]);
}

/**
 * Get the HEAD commit message.
 * Used to check idempotency marker in fix tool.
 */
export async function headMessage(wt: string): Promise<string> {
  return git(wt, ["log", "-1", "--format=%B"]);
}

/**
 * Compute diff against base branch (after commit).
 * Returns files, added/removed counts, and patch with 25 lines of context.
 * Uses origin/<base>...HEAD for committed work.
 */
export async function diffAgainstBase(
  wt: string,
  base: string
): Promise<{ files: string[]; added: number; removed: number; patch: string }> {
  // Fetch origin/base to ensure we have it
  await git(wt, ["fetch", "origin", base]);

  // Get numstat
  const numstat = await git(wt, ["diff", `origin/${base}...HEAD`, "--numstat"]);

  let added = 0;
  let removed = 0;
  const files: string[] = [];

  for (const line of numstat.split("\n")) {
    if (!line.trim()) continue;
    const parts = line.split("\t");
    if (parts.length >= 3) {
      const a = parts[0] === "-" ? 0 : parseInt(parts[0], 10);
      const r = parts[1] === "-" ? 0 : parseInt(parts[1], 10);
      if (!isNaN(a)) added += a;
      if (!isNaN(r)) removed += r;
      files.push(parts[2]);
    }
  }

  // Get patch with 25 lines of context
  const patch = await git(wt, ["diff", `origin/${base}...HEAD`, "-U25"]);

  return { files, added, removed, patch };
}

/**
 * Get the HEAD commit SHA (first 7 characters).
 * Convenience for short SHA display.
 */
export async function headShaShort(wt: string): Promise<string> {
  return git(wt, ["rev-parse", "--short", "HEAD"]);
}

/**
 * Remove a worktree.
 */
export async function removeWorktree(repoPath: string, wt: string): Promise<void> {
  await git(repoPath, ["worktree", "remove", wt, "--force"]);
  await rm(wt, { recursive: true, force: true }).catch(() => {
    // Ignore if already removed
  });
}
