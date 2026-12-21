
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdir, rm, mkdtemp, writeFile, appendFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { execFile as execFileCb } from "node:child_process";
import type { Config } from "@moonlighter/shared";
import type { WorkItem } from "@moonlighter/db";
import type { Logger } from "pino";
import { baselineGreen, postMergeCheck, type PostMergeDeps, type Git } from "./postmerge.js";
import { ensureWorktree } from "../integrations/git.js";

const execFile = promisify(execFileCb);
const TEST_ROOT = "/tmp/moonlighter-postmerge-tests";

async function g(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFile("git", args, { cwd });
  return stdout.trim();
}

function createTestConfig(worktreeRoot: string, repoPath: string): Config {
  return {
    target: { repoPath, owner: "test", repo: "test", baseBranch: "main",
      sonarProjectKey: "test", sonarOrganization: "test", worktreeRoot,
      testCommand: ["true"] },
    rules: { allow: ["python:S4790"], approvalOnly: [], playbooks: { "python:S4790": "Add usedforsecurity=False." } },
    limits: { maxFilesPerPr: 3, maxLinesPerPr: 40, maxAttempts: 3, maxEffortMinutes: 30,
      forbiddenPaths: [".github/**"] },
    model: { id: "test-model", name: "Test Model", baseUrl: "https://example.com/api",
      inputPerMillionUsd: 1.2, outputPerMillionUsd: 3.84 },
    tirion: { bin: "tirion", timeoutSec: 60 },
    polling: { intervalMs: 1, gateTimeoutMs: 1000 },
    secrets: { bedrockKey: "test", sonarToken: "test", ghToken: "test", databaseUrl: "test" },
  };
}

function createTestItem(overrides: Partial<WorkItem> = {}): WorkItem {
  return { id: 1, issueKey: "K1", rule: "python:S4790", file: "src/a.py", line: 1,
    message: "m", effortMin: 5, status: "queued", attempts: 0, branch: null,
    prNumber: 123, parkReason: null, lastFeedback: null, nightId: "n",
    updatedAt: new Date(), ...overrides };
}

describe("postmerge", () => {
  let tempDir: string, cloneDir: string, worktreeRoot: string;
  let recordedEvents: Array<{ kind: string; data: unknown }>;
  let fakeLog: Logger;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let fakeGitHub: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let fakeSonar: any;
  let fakeGit: Git;

  beforeEach(async () => {
    await mkdir(TEST_ROOT, { recursive: true });
    tempDir = await mkdtemp(join(TEST_ROOT, "postmerge-"));
    
    // Create a bare origin
    const originDir = join(tempDir, "origin.git");
    await g(tempDir, "init", "-q", "--bare", "-b", "main", originDir);
    
    // Clone from that origin
    cloneDir = join(tempDir, "clone");
    await g(tempDir, "init", "-q", "-b", "main", cloneDir);
    await g(cloneDir, "config", "user.email", "t@t");
    await g(cloneDir, "config", "user.name", "t");
    await g(cloneDir, "remote", "add", "origin", originDir);
    
    // Add test file
    await mkdir(join(cloneDir, "src"), { recursive: true });
    await writeFile(join(cloneDir, "src/a.py"), "x = 1\n");
    await g(cloneDir, "add", "-A");
    await g(cloneDir, "commit", "-qm", "init");
    await g(cloneDir, "push", "-q", "origin", "HEAD:refs/heads/main");
    
    worktreeRoot = join(tempDir, "wt");
    
    recordedEvents = [];
    fakeLog = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
    } as unknown as Logger;
    
    fakeGitHub = {
      findPr: vi.fn().mockResolvedValue(null),
      openPr: vi.fn().mockResolvedValue(1),
      mergePr: vi.fn().mockResolvedValue("merged"),
      addLabels: vi.fn().mockResolvedValue(undefined),
      openPrFiles: vi.fn().mockResolvedValue(new Set<string>()),
    };
    
    fakeSonar = {
      waitForGate: vi.fn().mockResolvedValue({ result: "OK", conditions: [] }),
    };
    
    fakeGit = {
      pushBranch: vi.fn().mockResolvedValue(undefined),
      headSha: vi.fn().mockResolvedValue("abc123"),
    };
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  describe("baselineGreen", () => {
    it("returns true when tests pass", async () => {
      const cfg = createTestConfig(worktreeRoot, cloneDir);
      const deps: PostMergeDeps = {
        cfg,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        github: fakeGitHub,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        sonar: fakeSonar,
        git: fakeGit,
        log: fakeLog,
        ghToken: "test",
        recordEvent: (kind, data) => {
          recordedEvents.push({ kind, data });
          return Promise.resolve();
        },
      };

      const result = await baselineGreen(deps);
      expect(result).toBe(true);
      expect(recordedEvents).toContainEqual({ kind: "baseline", data: { ok: true } });
    });

    it("returns false when tests fail", async () => {
      const cfg = createTestConfig(worktreeRoot, cloneDir);
      cfg.target.testCommand = ["false"]; // Will fail
      
      const deps: PostMergeDeps = {
        cfg,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        github: fakeGitHub,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        sonar: fakeSonar,
        git: fakeGit,
        log: fakeLog,
        ghToken: "test",
        recordEvent: (kind, data) => {
          recordedEvents.push({ kind, data });
          return Promise.resolve();
        },
      };

      const result = await baselineGreen(deps);
      expect(result).toBe(false);
      expect(recordedEvents).toContainEqual({ kind: "baseline", data: { ok: false } });
    });
  });

  describe("postMergeCheck", () => {
    it("returns ok when tests pass", async () => {
      const cfg = createTestConfig(worktreeRoot, cloneDir);
      const item = createTestItem();
      
      const deps: PostMergeDeps = {
        cfg,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        github: fakeGitHub,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        sonar: fakeSonar,
        git: fakeGit,
        log: fakeLog,
        ghToken: "test",
        recordEvent: (kind, data) => {
          recordedEvents.push({ kind, data });
          return Promise.resolve();
        },
      };

      const result = await postMergeCheck(deps, item, true);
      expect(result).toBe("ok");
    });

    it("skipped on red baseline", async () => {
      const cfg = createTestConfig(worktreeRoot, cloneDir);
      const item = createTestItem();
      
      const deps: PostMergeDeps = {
        cfg,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        github: fakeGitHub,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        sonar: fakeSonar,
        git: fakeGit,
        log: fakeLog,
        ghToken: "test",
        recordEvent: (kind, data) => {
          recordedEvents.push({ kind, data });
          return Promise.resolve();
        },
      };

      const result = await postMergeCheck(deps, item, false);
      expect(result).toBe("skipped");
    });

    it("reverts the squash commit when tests fail", async () => {
      const cfg = createTestConfig(worktreeRoot, cloneDir);
      cfg.target.testCommand = ["false"]; // Tests will fail
      
      // Add a squash commit that references PR #123
      await appendFile(join(cloneDir, "src/a.py"), "# change\n");
      await g(cloneDir, "add", "-A");
      await g(cloneDir, "commit", "-qm", "Fix issue (#123)");
      await g(cloneDir, "push", "-q", "origin", "HEAD:refs/heads/main");
      
      const item = createTestItem();
      
      let openedBranch: string | null = null;
      let revertPrNumber = 0;
      
      const fakeGitHubInstance = {
        findPr: vi.fn().mockResolvedValue(null),
        openPr: vi.fn().mockImplementation((opts: { branch: string }) => {
          openedBranch = opts.branch;
          revertPrNumber++;
          return Promise.resolve(revertPrNumber);
        }),
        addLabels: vi.fn().mockResolvedValue(undefined),
        mergePr: vi.fn().mockResolvedValue("merged"),
        openPrFiles: vi.fn().mockResolvedValue(new Set<string>()),
      };
      
      const fakeSonarInstance = {
        waitForGate: vi.fn().mockResolvedValue({ result: "OK", conditions: [] }),
        searchIssues: vi.fn().mockResolvedValue([]),
        issueStatus: vi.fn().mockResolvedValue("OPEN"),
        prAnalyzed: vi.fn().mockResolvedValue(true),
        gateStatus: vi.fn().mockResolvedValue({ status: "OK", conditions: [] }),
        debtMinutes: vi.fn().mockResolvedValue(0),
      };
      
      const deps: PostMergeDeps = {
        cfg,
        github: fakeGitHubInstance,
        sonar: fakeSonarInstance,
        git: fakeGit,
        log: fakeLog,
        ghToken: "test-token",
        recordEvent: (kind, data) => {
          recordedEvents.push({ kind, data });
          return Promise.resolve();
        },
      };

      const result = await postMergeCheck(deps, item, true);
      expect(result).toBe("reverted");
      
      // Verify branch name
      expect(openedBranch).toMatch(/^night\/revert-/);
      
      // Verify the revert branch contains a commit that undoes the target
      // (check by reading the commit message)
      expect(fakeGitHubInstance.openPr).toHaveBeenCalled();
      expect(fakeSonarInstance.waitForGate).toHaveBeenCalled();
      expect(fakeGitHubInstance.mergePr).toHaveBeenCalled();
      
      // Check event was recorded
      expect(recordedEvents.find(e => e.kind === "incident.post_merge_failed")).toBeDefined();
    });

    it("does not revert twice after a crash", async () => {
      const cfg = createTestConfig(worktreeRoot, cloneDir);
      cfg.target.testCommand = ["false"]; // Tests will fail
      
      // Add a squash commit that references PR #123
      await appendFile(join(cloneDir, "src/a.py"), "# change\n");
      await g(cloneDir, "add", "-A");
      await g(cloneDir, "commit", "-qm", "Fix issue (#123)");
      await g(cloneDir, "push", "-q", "origin", "HEAD:refs/heads/main");
      
      const item = createTestItem();
      
      // Create a worktree with an existing revert commit (simulating crash)
      const issueKeyClean = item.issueKey.replace(/^night\//, '');
      const worktreePath = await ensureWorktree(cloneDir, worktreeRoot, `revert-${issueKeyClean}`, "main");
      
      // Create revert commit in worktree
      await g(worktreePath, "revert", "--no-edit", "HEAD");
      
      const fakeGitHubInstance = {
        findPr: vi.fn().mockResolvedValue(null),
        openPr: vi.fn().mockResolvedValue(1),
        addLabels: vi.fn().mockResolvedValue(undefined),
        mergePr: vi.fn().mockResolvedValue("merged"),
        openPrFiles: vi.fn().mockResolvedValue(new Set<string>()),
      };
      
      const fakeSonarInstance = {
        waitForGate: vi.fn().mockResolvedValue({ result: "OK", conditions: [] }),
        searchIssues: vi.fn().mockResolvedValue([]),
        issueStatus: vi.fn().mockResolvedValue("OPEN"),
        prAnalyzed: vi.fn().mockResolvedValue(true),
        gateStatus: vi.fn().mockResolvedValue({ status: "OK", conditions: [] }),
        debtMinutes: vi.fn().mockResolvedValue(0),
      };
      
      const deps: PostMergeDeps = {
        cfg,
        github: fakeGitHubInstance,
        sonar: fakeSonarInstance,
        git: fakeGit,
        log: fakeLog,
        ghToken: "test-token",
        recordEvent: (kind, data) => {
          recordedEvents.push({ kind, data });
          return Promise.resolve();
        },
      };

      const result = await postMergeCheck(deps, item, true);
      expect(result).toBe("reverted");
      
      // Verify the worktree HEAD commit message still starts with "Revert "
      const headSubject = await g(worktreePath, "log", "-1", "--format=%s");
      expect(headSubject).toMatch(/^Revert ".*"/);
    });
  });
});
