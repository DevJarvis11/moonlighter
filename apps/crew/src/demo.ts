import { join, dirname } from "node:path";
import { promisify } from "node:util";
import { execFile as execFileCb } from "node:child_process";
import { mkdir, rm, writeFile, readFile, access } from "node:fs/promises";
import { scriptedModel } from "@future-agi/omega-core/testing";
import type { SonarIssue, Config } from "@moonlighter/shared";
import type { SonarClient } from "./integrations/sonar.js";
import type { GitHubClient } from "./integrations/github.js";

const execFile = promisify(execFileCb);

/**
 * Demo mode constants
 */
export const DEMO_GATE_MS = parseInt(process.env["DEMO_GATE_MS"] ?? "8000", 10);

/**
 * Get the demo database URL from environment.
 * Throws if DEMO_DATABASE_URL is not set.
 */
export function demoDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const url = env["DEMO_DATABASE_URL"];
  if (!url || url === "") {
    throw new Error("DEMO_DATABASE_URL is not set. Run the demo with: pnpm demo:pull-the-plug");
  }
  return url;
}

/**
 * Paths for the demo environment.
 * All under <repoRoot>/.demo
 */
export interface DemoPaths {
  demoDir: string;
  targetDir: string;
  originDir: string;
  stateFile: string;
  worktreeRoot: string;
}

/**
 * Get demo paths for a given repo root.
 */
export function demoPaths(repoRoot: string): DemoPaths {
  const demoDir = join(repoRoot, ".demo");
  return {
    demoDir,
    targetDir: join(demoDir, "target"),
    originDir: join(demoDir, "origin.git"),
    stateFile: join(demoDir, "github.json"),
    worktreeRoot: join(demoDir, "worktrees"),
  };
}

/**
 * State file for GitHub demo
 */
interface GitHubState {
  next: number;
  prs: Array<{
    number: number;
    branch: string;
    title: string;
    state: string;
    merged: boolean;
  }>;
}

/**
 * Seed the demo repository with initial Python files.
 * Creates .demo/target (clone) with origin .demo/origin.git (bare).
 */
export async function seedDemoRepo(repoRoot: string): Promise<void> {
  const { targetDir, originDir } = demoPaths(repoRoot);

  // Check if already exists
  try {
    await access(join(targetDir, ".git"));
    // Already exists
    return;
  } catch {
    // Does not exist, create it
  }

  // Initialize bare repo with main branch (directly in root to avoid cross-device link)
  await execFile("git", ["init", "-q", "--bare", "-b", "main", originDir]);

  // Initialize target repo on main branch
  await mkdir(targetDir, { recursive: true });
  await execFile("git", ["init", "-q", "-b", "main"], { cwd: targetDir });

  // Set local identity before any commits
  await execFile("git", ["config", "user.email", "demo@moonlighter.local"], { cwd: targetDir });
  await execFile("git", ["config", "user.name", "Moonlighter demo"], { cwd: targetDir });

  // Add remote origin
  await execFile("git", ["remote", "add", "origin", originDir], { cwd: targetDir });

  // Create Python files
  const hashingContent = `import hashlib

def hash_data(data: str) -> str:
    return hashlib.md5(data.encode()).hexdigest()
`;

  const tokensContent = `import hashlib

def tokenize(text: str) -> str:
    return hashlib.md5(text.encode()).hexdigest()
`;

  const checksContent = `import hashlib

def check_value(value: str) -> str:
    return hashlib.md5(value.encode()).hexdigest()
`;

  const testContent = `import unittest
import sys
sys.path.insert(0, 'src')
from hashing import hash_data
from tokens import tokenize
from checks import check_value

class TestAll(unittest.TestCase):
    def test_hash_data(self):
        self.assertEqual(hash_data("test"), "098f6bcd4621d373cade4e832627b4f6")
    
    def test_tokenize(self):
        self.assertEqual(tokenize("test"), "098f6bcd4621d373cade4e832627b4f6")
    
    def test_check_value(self):
        self.assertEqual(check_value("test"), "098f6bcd4621d373cade4e832627b4f6")

if __name__ == '__main__':
    unittest.main()
`;

  // Create src and tests directories
  await mkdir(join(targetDir, "src"), { recursive: true });
  await mkdir(join(targetDir, "tests"), { recursive: true });

  // Write files
  await writeFile(join(targetDir, "src", "hashing.py"), hashingContent);
  await writeFile(join(targetDir, "src", "tokens.py"), tokensContent);
  await writeFile(join(targetDir, "src", "checks.py"), checksContent);
  await writeFile(join(targetDir, "tests", "test_all.py"), testContent);

  // Commit and push
  await execFile("git", ["add", "-A"], { cwd: targetDir });
  await execFile("git", ["commit", "-q", "-m", "Initial commit with md5 usage"], { cwd: targetDir });
  await execFile("git", ["push", "-q", "origin", "HEAD:refs/heads/main"], { cwd: targetDir });
  await execFile("git", ["branch", "--set-upstream-to", "origin/main", "main"], { cwd: targetDir });
}

/**
 * Create demo Sonar client.
 * Returns 3 python:S4790 issues for the demo repo, waits 8000ms for gate.
 */
export function createDemoSonar(stateFile: string): SonarClient {
  let gateStartTime = 0;

  return {
    searchIssues: function(): Promise<SonarIssue[]> {
      return Promise.resolve([
        {
          key: "DEMO-1",
          rule: "python:S4790",
          component: "demo:src/hashing.py",
          file: "src/hashing.py",
          line: 4,
          message: "Make sure that hashing data is safe here.",
          effortMin: 10,
          severity: "MAJOR",
        },
        {
          key: "DEMO-2",
          rule: "python:S4790",
          component: "demo:src/tokens.py",
          file: "src/tokens.py",
          line: 4,
          message: "Make sure that hashing data is safe here.",
          effortMin: 10,
          severity: "MAJOR",
        },
        {
          key: "DEMO-3",
          rule: "python:S4790",
          component: "demo:src/checks.py",
          file: "src/checks.py",
          line: 4,
          message: "Make sure that hashing data is safe here.",
          effortMin: 10,
          severity: "MAJOR",
        },
      ]);
    },

    issueStatus: async function(key: string): Promise<"OPEN" | "CONFIRMED" | "CLOSED" | "RESOLVED" | "REOPENED"> {
      // Read GitHub state to check if PR for this issue is merged
      try {
        const data = await readFile(stateFile, "utf-8");
        const state = JSON.parse(data) as GitHubState;
        const issueNum = parseInt(key.replace("DEMO-", ""), 10);
        const pr = state.prs.find(p => p.number === issueNum);
        if (pr && pr.merged) {
          return "CLOSED";
        }
      } catch {
        // Ignore if file doesn't exist
      }
      return "OPEN";
    },

    prAnalyzed: function(): Promise<boolean> {
      return Promise.resolve(true);
    },

    gateStatus: function(): Promise<{ status: "OK" | "ERROR" | "NONE"; conditions: unknown[] }> {
      return Promise.resolve({ status: "OK", conditions: [] });
    },

    async waitForGate(
      prNumber: number,
      sha: string,
      opts: { intervalMs: number; timeoutMs: number; sleep?: (ms: number) => Promise<void>; now?: () => number }
    ): Promise<{ result: "OK" | "ERROR" | "timeout"; conditions: unknown[] }> {
      const sleep = opts.sleep ?? ((ms: number) => new Promise(resolve => setTimeout(resolve, ms)));
      const now = opts.now ?? Date.now;

      if (gateStartTime === 0) {
        gateStartTime = now();
      }

      // Wait for DEMO_GATE_MS
      const elapsed = now() - gateStartTime;
      const remaining = DEMO_GATE_MS - elapsed;
      if (remaining > 0) {
        await sleep(remaining);
      }

      return { result: "OK", conditions: [] };
    },

    debtMinutes: async function(): Promise<number> {
      // Read GitHub state to count merged PRs
      let mergedCount = 0;
      try {
        const data = await readFile(stateFile, "utf-8");
        const state = JSON.parse(data) as GitHubState;
        mergedCount = state.prs.filter(p => p.merged).length;
      } catch {
        // Ignore if file doesn't exist
      }
      return 30 - 10 * mergedCount;
    },
  };
}

/**
 * Create demo GitHub client.
 * State is persisted to .demo/github.json, survives SIGKILL.
 */
export function createDemoGitHub(stateFile: string, originDir: string): GitHubClient {
  async function readState(): Promise<GitHubState> {
    try {
      await mkdir(dirname(stateFile), { recursive: true });
      const data = await readFile(stateFile, "utf-8");
      return JSON.parse(data) as GitHubState;
    } catch {
      // Create directory and return default state if file doesn't exist
      await mkdir(dirname(stateFile), { recursive: true });
      return { next: 1, prs: [] };
    }
  }

  async function writeState(state: GitHubState): Promise<void> {
    await mkdir(dirname(stateFile), { recursive: true });
    await writeFile(stateFile, JSON.stringify(state, null, 2));
  }

  return {
    async findPr(branch: string): Promise<{ number: number; state: string; merged: boolean } | null> {
      const state = await readState();
      const pr = state.prs.find(p => p.branch === branch);
      if (!pr) return null;
      return { number: pr.number, state: pr.state, merged: pr.merged };
    },

    async openPr(opts: { branch: string; title: string; body: string }): Promise<number> {
      const state = await readState();
      
      // Check if PR already exists (idempotent)
      const existing = state.prs.find(p => p.branch === opts.branch && p.state === "open");
      if (existing) {
        return existing.number;
      }

      // Create new PR
      const number = state.next;
      state.next += 1;
      state.prs.push({
        number,
        branch: opts.branch,
        title: opts.title,
        state: "open",
        merged: false,
      });
      await writeState(state);
      return number;
    },

    mergePr: async function(number: number): Promise<"merged" | "already_merged" | "conflict" | "not_mergeable"> {
      const state = await readState();
      const pr = state.prs.find(p => p.number === number);
      
      if (!pr) {
        return "not_mergeable";
      }

      if (pr.merged) {
        return "already_merged";
      }

      // Merge in git: fast-forward origin main
      // Fetch the branch into origin
      const branch = pr.branch;
      const targetDir = join(dirname(originDir), "target");
      
      await execFile("git", ["-C", targetDir, "fetch", "origin", branch]);

      // Create a temp worktree and merge with squash
      const worktreeDir = join(dirname(originDir), `merge-${String(number)}`);
      try {
        await mkdir(worktreeDir, { recursive: true });
        await execFile("git", ["worktree", "add", worktreeDir, "origin/main"], { cwd: targetDir });
        await execFile("git", ["merge", "--squash", `origin/${branch}`], { cwd: worktreeDir });
        await execFile("git", ["commit", "-m", `${pr.title} (#${String(number)})`], { cwd: worktreeDir });
        await execFile("git", ["push", "origin", "HEAD:main"], { cwd: worktreeDir });
      } finally {
        // Clean up worktree
        try {
          await execFile("git", ["worktree", "remove", worktreeDir, "--force"], { cwd: targetDir });
        } catch {
          // Ignore cleanup errors
        }
        try {
          await rm(worktreeDir, { recursive: true, force: true });
        } catch {
          // Ignore cleanup errors
        }
      }

      // Update state
      pr.merged = true;
      pr.state = "closed";
      await writeState(state);

      return "merged";
    },

    addLabels: function(): Promise<void> {
      // No-op in demo mode
      return Promise.resolve();
    },

    openPrFiles: function(): Promise<Set<string>> {
      return Promise.resolve(new Set());
    },
  };
}

/**
 * Create a demo config.
 * Replaces secrets with demo values, sets up demo paths.
 */
function omitSetup<T extends { setupCommand?: unknown }>(
  target: T
): Omit<T, "setupCommand"> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { setupCommand: _removed, ...rest } = target;
  return rest;
}

export function createDemoConfig(repoRoot: string, baseConfig: Config, env: NodeJS.ProcessEnv = process.env): Config {
  const { targetDir, worktreeRoot } = demoPaths(repoRoot);

  return {
    ...baseConfig,
    target: {
      ...omitSetup(baseConfig.target),
      repoPath: targetDir,
      worktreeRoot,
      sonarProjectKey: "demo",
      sonarOrganization: "demo",
      baseBranch: "main",
      testCommand: ["python3", "-m", "unittest", "discover", "-s", "tests", "-q"],
      owner: "demo",
      repo: "demo",
    },
    rules: {
      ...baseConfig.rules,
      allow: ["python:S4790"],
    },
    tirion: {
      ...baseConfig.tirion,
      bin: join(repoRoot, "scripts", "fake-tirion"),
    },
    secrets: {
      bedrockKey: "demo",
      sonarToken: "demo",
      ghToken: "demo",
      databaseUrl: demoDatabaseUrl(env),
    },
  };
}

/**
 * Create a scripted model for demo mode.
 * Returns approve verdicts for all review items.
 */
export function createDemoModel(modelId: string) {
  return scriptedModel({
    id: modelId,
    turns: Array.from({ length: 50 }, () => ({
      content: JSON.stringify({
        verdict: "approve",
        reason: "demo: scripted reviewer",
      }),
    })),
  });
}

/**
 * Demo budget factory for demo mode.
 * No spend tracking - returns a mock budget that never blocks.
 */
export const demoBudgetFactory: typeof import("./core/budget.js").createNightBudget = (opts) => ({
  model: opts.baseModel,
  ledger: {
    snapshot: () => ({ inputTokens: 0, outputTokens: 0, totalTokens: 0, usd: opts.spentUsd }),
  } as unknown as import("@future-agi/omega-core").OmegaSpendBudgetLedger,
  isExhausted: () => false,
  spentUsd: () => opts.spentUsd,
});
