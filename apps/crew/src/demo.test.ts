import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { join } from "node:path";
import { rm, mkdir, readFile, writeFile, mkdtemp } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Config } from "@moonlighter/shared";
import { 
  seedDemoRepo, 
  createDemoSonar, 
  createDemoGitHub,
  createDemoConfig,
  createDemoModel,
  demoBudgetFactory,
  DEMO_GATE_MS,
  demoPaths,
  demoDatabaseUrl,
} from "./demo.js";

const exec = promisify(execFile);

let testDir: string;
let demoDir: string;

const TEST_ROOT = join("/tmp", "moonlighter-demo-tests");

describe("demo", () => {
  beforeEach(async () => {
    await mkdir(TEST_ROOT, { recursive: true });
    testDir = await mkdtemp(join(TEST_ROOT, "demo-test-"));
    demoDir = join(testDir, ".demo");
  });

  afterEach(async () => {
    await rm(testDir, { recursive: true, force: true });
  });

  describe("seedDemoRepo", () => {
    it("creates repo with 3 Python files containing md5 calls", async () => {
      await seedDemoRepo(testDir);

      const { targetDir, originDir } = demoPaths(testDir);

      // Check that dirs exist
      await expect(access(targetDir), "target dir exists").resolves.toBeUndefined();
      await expect(access(originDir), "origin.git dir exists").resolves.toBeUndefined();

      // Check files exist
      await expect(access(join(targetDir, "src", "hashing.py"))).resolves.toBeUndefined();
      await expect(access(join(targetDir, "src", "tokens.py"))).resolves.toBeUndefined();
      await expect(access(join(targetDir, "src", "checks.py"))).resolves.toBeUndefined();
      await expect(access(join(targetDir, "tests", "test_all.py"))).resolves.toBeUndefined();

      // Verify it's a git repo
      const { stdout: branch } = await exec("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: targetDir });
      expect(branch.trim(), "branch is main").toBe("main");

      // Verify it was pushed to origin
      const { stdout: remote } = await exec("git", ["remote", "-v"], { cwd: targetDir });
      expect(remote).toContain("origin");
      expect(remote).toContain(originDir);

      // Check that files contain md5
      const hashing = await readFile(join(targetDir, "src", "hashing.py"), "utf-8");
      expect(hashing).toContain("hashlib.md5");
    });

    async function access(p: string): Promise<void> {
      const fs = await import("node:fs/promises");
      return fs.access(p);
    }
  });

  describe("createDemoSonar", () => {
    let stateFile: string;

    beforeEach(async () => {
      stateFile = join(demoDir, "github.json");
      await mkdir(demoDir, { recursive: true });
    });

    it("returns 3 python:S4790 issues", async () => {
      const sonar = createDemoSonar(stateFile);
      const issues = await sonar.searchIssues();
      
      expect(issues).toHaveLength(3);
      expect(issues[0]).toEqual({
        key: "DEMO-1",
        rule: "python:S4790",
        component: "demo:src/hashing.py",
        file: "src/hashing.py",
        line: 4,
        message: "Make sure that hashing data is safe here.",
        effortMin: 10,
        severity: "MAJOR",
      });
      expect(issues[1].key).toBe("DEMO-2");
      expect(issues[2].key).toBe("DEMO-3");
    });

    it("waitForGate sleeps DEMO_GATE_MS then returns OK", async () => {
      const sonar = createDemoSonar(stateFile);
      const sleepCalls: number[] = [];
      const nowCalls: number[] = [];
      
      const result = await sonar.waitForGate(1, "sha", {
        intervalMs: 1000,
        timeoutMs: 10000,
        sleep: (ms: number) => { sleepCalls.push(ms); return Promise.resolve(); },
        now: () => { const t = Date.now(); nowCalls.push(t); return t; },
      });
      
      expect(result.result).toBe("OK");
      expect(result.conditions).toEqual([]);
      // Should have slept approximately DEMO_GATE_MS
      expect(sleepCalls.length).toBe(1);
      expect(sleepCalls[0]).toBeLessThanOrEqual(DEMO_GATE_MS + 100);
    });

    it("debtMinutes returns 30 minus 10 per merged PR", async () => {
      const sonar = createDemoSonar(stateFile);
      
      // Initial state: no merged PRs
      let debt = await sonar.debtMinutes();
      expect(debt).toBe(30);

      // Add a merged PR to state
      await writeFile(stateFile, JSON.stringify({
        next: 2,
        prs: [{ number: 1, branch: "night/DEMO-1", title: "Fix", state: "closed", merged: true }],
      }));

      debt = await sonar.debtMinutes();
      expect(debt).toBe(20);

      // Add another merged PR
      const stateData = JSON.parse(await readFile(stateFile, "utf-8")) as { next: number; prs: Array<{ number: number; branch: string; title: string; state: string; merged: boolean }> };
      stateData.prs.push({ number: 2, branch: "night/DEMO-2", title: "Fix 2", state: "closed", merged: true });
      await writeFile(stateFile, JSON.stringify(stateData));

      debt = await sonar.debtMinutes();
      expect(debt).toBe(10);
    });

    it("issueStatus returns CLOSED for merged PRs", async () => {
      const sonar = createDemoSonar(stateFile);
      
      // No state file
      let status = await sonar.issueStatus("DEMO-1");
      expect(status).toBe("OPEN");

      // Add merged PR
      await writeFile(stateFile, JSON.stringify({
        next: 2,
        prs: [{ number: 1, branch: "night/DEMO-1", title: "Fix", state: "closed", merged: true }],
      }));

      status = await sonar.issueStatus("DEMO-1");
      expect(status).toBe("CLOSED");
    });
  });

  describe("createDemoGitHub", () => {
    let stateFile: string;
    let originDir: string;

    beforeEach(async () => {
      stateFile = join(demoDir, "github.json");
      originDir = join(demoDir, "origin.git");
      await mkdir(demoDir, { recursive: true });
      // Create bare origin repo with main branch
      await exec("git", ["init", "-q", "--bare", "-b", "main", originDir]);
    });

    it("openPr is idempotent - returns same number for same branch", async () => {
      const github = createDemoGitHub(stateFile, originDir);
      
      const num1 = await github.openPr({
        branch: "night/DEMO-1",
        title: "Fix DEMO-1",
        body: "Fix",
      });
      
      const num2 = await github.openPr({
        branch: "night/DEMO-1",
        title: "Fix DEMO-1",
        body: "Fix",
      });
      
      expect(num1).toBe(num2);
      expect(num1).toBe(1);

      // Verify state persisted
      const state = JSON.parse(await readFile(stateFile, "utf-8")) as { prs: Array<{ number: number; branch: string; state: string; merged: boolean }> };
      expect(state.prs).toHaveLength(1);
      expect(state.prs[0]).toMatchObject({
        number: 1,
        branch: "night/DEMO-1",
        state: "open",
        merged: false,
      });
    });

    it("mergePr merges and fast-forwards origin main", async () => {
      // Create target repo with initial commit
      const targetDir = join(demoDir, "target");
      await exec("git", ["clone", "-q", originDir, targetDir]);
      // Set identity before commits
      await exec("git", ["config", "user.email", "demo@moonlighter.local"], { cwd: targetDir });
      await exec("git", ["config", "user.name", "Moonlighter demo"], { cwd: targetDir });
      await writeFile(join(targetDir, "README.md"), "# test\n");
      await exec("git", ["add", "-A"], { cwd: targetDir });
      await exec("git", ["commit", "-q", "-m", "Initial"], { cwd: targetDir });
      await exec("git", ["push", "-q", "origin", "HEAD:refs/heads/main"], { cwd: targetDir });

      // Create a branch with changes
      await exec("git", ["checkout", "-q", "-b", "night/DEMO-1"], { cwd: targetDir });
      await writeFile(join(targetDir, "fix.txt"), "fixed\n");
      await exec("git", ["add", "-A"], { cwd: targetDir });
      await exec("git", ["commit", "-q", "-m", "Fix DEMO-1"], { cwd: targetDir });
      await exec("git", ["push", "-q", "-u", "origin", "night/DEMO-1"], { cwd: targetDir });

      // Setup state file
      await writeFile(stateFile, JSON.stringify({
        next: 2,
        prs: [{ number: 1, branch: "night/DEMO-1", title: "Fix DEMO-1", state: "open", merged: false }],
      }));

      const github = createDemoGitHub(stateFile, originDir);
      const result = await github.mergePr(1, "sha");
      
      expect(result).toBe("merged");

      // Verify state was updated
      const stateAfter = JSON.parse(await readFile(stateFile, "utf-8")) as { prs: Array<{ merged: boolean; state: string }> };
      expect(stateAfter.prs[0].merged).toBe(true);
      expect(stateAfter.prs[0].state).toBe("closed");

      // Verify origin main contains the squash commit
      await exec("git", ["fetch", "origin"], { cwd: targetDir });
      const { stdout: log } = await exec("git", ["log", "origin/main", "--oneline"], { cwd: targetDir });
      expect(log).toContain("#1)");
    });
  });

  describe("createDemoConfig", () => {
    it("excludes setupCommand from target", () => {
      const cfgWithSetup: Config = {
        target: {
          repoPath: "/tmp/test",
          owner: "test",
          repo: "test",
          baseBranch: "main",
          sonarProjectKey: "test",
          sonarOrganization: "test",
          worktreeRoot: "/tmp/worktrees",
          testCommand: ["python3", "-m", "unittest"],
          setupCommand: ["uv", "sync"],
        },
        rules: {
          allow: ["python:S4790"],
          approvalOnly: [],
          playbooks: {},
        },
        limits: {
          maxFilesPerPr: 10,
          maxLinesPerPr: 500,
          maxAttempts: 3,
          maxEffortMinutes: 30,
          forbiddenPaths: [],
        },
        model: {
          id: "test",
          name: "Test",
          baseUrl: "https://example.com",
          inputPerMillionUsd: 1,
          outputPerMillionUsd: 1,
        },
        tirion: {
          bin: "/usr/bin/tirion",
          timeoutSec: 60,
        },
        polling: {
          intervalMs: 1000,
          gateTimeoutMs: 10000,
        },
        secrets: {
          bedrockKey: "test",
          sonarToken: "test",
          ghToken: "test",
          databaseUrl: "test",
        },
      };

      const env = { DEMO_DATABASE_URL: "postgres://demo@localhost:54329/moonlighter_demo" };
      const result = createDemoConfig(testDir, cfgWithSetup, env);
      expect(result.target.setupCommand).toBeUndefined();
    });
  });

  describe("createDemoModel", () => {
    it("returns a model with the specified id", () => {
      const model = createDemoModel("glm5");
      expect(model.id).toBe("glm5");
    });
  });

  describe("demoDatabaseUrl", () => {
    it("returns the DEMO_DATABASE_URL env value when set", () => {
      const env = { DEMO_DATABASE_URL: "postgres://demo@localhost:54329/moonlighter_demo" };
      const url = demoDatabaseUrl(env);
      expect(url).toBe("postgres://demo@localhost:54329/moonlighter_demo");
    });

    it("throws when DEMO_DATABASE_URL is not set", () => {
      expect(() => demoDatabaseUrl({})).toThrow("DEMO_DATABASE_URL is not set. Run the demo with: pnpm demo:pull-the-plug");
    });

    it("throws when DEMO_DATABASE_URL is empty string", () => {
      expect(() => demoDatabaseUrl({ DEMO_DATABASE_URL: "" })).toThrow("DEMO_DATABASE_URL is not set. Run the demo with: pnpm demo:pull-the-plug");
    });
  });

  describe("demoBudgetFactory", () => {
    it("returns the base model unchanged", () => {
      const baseModel = { id: "test-model" } as unknown as import("@future-agi/omega-core").ModelProvider;
      const budget = demoBudgetFactory({
        nightId: "test-night",
        budgetUsd: 10,
        cfg: {} as import("@moonlighter/shared").Config,
        spentUsd: 0,
        baseModel,
      });
      expect(budget.model).toBe(baseModel);
    });
  });
});
