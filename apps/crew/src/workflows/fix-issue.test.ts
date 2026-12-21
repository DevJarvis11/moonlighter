import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdir, rm, mkdtemp, writeFile, appendFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { execFile as execFileCb } from "node:child_process";
import { scriptedModel } from "@future-agi/omega-core/testing";
import type { WorkItem } from "@moonlighter/db";
import type { Config } from "@moonlighter/shared";
import type { FixDeps, FixStore } from "./tools.js";
import type { TirionResult } from "../integrations/tirion.js";
import { runItem, resumeOrRun } from "./runner.js";
import * as git from "../integrations/git.js";

const execFile = promisify(execFileCb);
const TEST_ROOT = "/tmp/moonlighter-fix-issue-tests";

async function g(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFile("git", args, { cwd });
  return stdout.trim();
}

interface StoredCheckpoint {
  workflowRunId: string;
  checkpoint: { completedNodeIds?: string[]; phase?: string; state?: { input?: { attempt?: number } } };
  meta: { phase: string; superstep: number };
}

class InMemoryStore implements FixStore {
  private items = new Map<number, Partial<WorkItem>>();
  private checkpoints = new Map<number, StoredCheckpoint[]>();
  updateItem(id: number, patch: Partial<WorkItem>): Promise<void> {
    const existing = this.items.get(id) ?? {};
    this.items.set(id, { ...existing, ...patch });
    return Promise.resolve();
  }
  saveCheckpoint(workItemId: number, workflowRunId: string, checkpoint: unknown, meta: { phase: string; superstep: number }): Promise<void> {
    const list = this.checkpoints.get(workItemId) ?? [];
    list.push({ workflowRunId, checkpoint: checkpoint as StoredCheckpoint["checkpoint"], meta });
    this.checkpoints.set(workItemId, list);
    return Promise.resolve();
  }
  latestCheckpoint(workItemId: number): Promise<{ workflowRunId: string; checkpoint: unknown } | null> {
    const list = this.checkpoints.get(workItemId);
    if (!list || list.length === 0) return Promise.resolve(null);
    const last = list[list.length - 1];
    return Promise.resolve({ workflowRunId: last.workflowRunId, checkpoint: last.checkpoint });
  }
  getItem(id: number) { return this.items.get(id); }
  getCheckpoints(id: number): StoredCheckpoint[] { return this.checkpoints.get(id) ?? []; }
  truncateAfter(workItemId: number, keep: StoredCheckpoint): void {
    const list = this.checkpoints.get(workItemId);
    if (!list) return;
    const keepIdx = list.findIndex(c => c.workflowRunId === keep.workflowRunId && c.meta.superstep === keep.meta.superstep);
    if (keepIdx >= 0) {
      this.checkpoints.set(workItemId, list.slice(0, keepIdx + 1));
    }
  }
}

function createTestConfig(worktreeRoot: string, repoPath: string, setupCommand?: string[]): Config {
  return {
    target: { repoPath, owner: "test", repo: "test", baseBranch: "main",
      sonarProjectKey: "test", sonarOrganization: "test", worktreeRoot,
      testCommand: ["true"], setupCommand },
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
    prNumber: null, parkReason: null, lastFeedback: null, nightId: "n",
    updatedAt: new Date(), ...overrides };
}

interface FakeApiCalls {
  tirion: number;
  gate: number;
  openPr: number;
  mergePr: number;
}

describe("fix-issue workflow", () => {
  let tempDir: string, cloneDir: string, worktreeRoot: string, promptDir: string;
  let store: InMemoryStore;
  let apiCalls: FakeApiCalls;
  let tirionResults: Array<(wt: string) => Promise<TirionResult>>;
  let gateResults: ("OK" | "ERROR")[];
  let reviewVerdict: "approve" | "reject";

  beforeEach(async () => {
    // Create temp directory
    await mkdir(TEST_ROOT, { recursive: true });
    tempDir = await mkdtemp(join(TEST_ROOT, "fix-issue-"));
    
    // Create a bare origin directly in tempDir (avoids cross-device link errors)
    const originDir = join(tempDir, "origin.git");
    await g(tempDir, "init", "-q", "--bare", "-b", "main", originDir);
    
    // Clone from that origin
    cloneDir = join(tempDir, "clone");
    await g(tempDir, "init", "-q", "-b", "main", cloneDir);
    await g(cloneDir, "config", "user.email", "t@t");
    await g(cloneDir, "config", "user.name", "t");
    await g(cloneDir, "remote", "add", "origin", originDir);
    
    // Add test file in src/
    await mkdir(join(cloneDir, "src"), { recursive: true });
    await writeFile(join(cloneDir, "src/a.py"), "x = 1\n");
    await g(cloneDir, "add", "-A");
    await g(cloneDir, "commit", "-qm", "init");
    await g(cloneDir, "push", "-q", "origin", "HEAD:refs/heads/main");

    worktreeRoot = join(tempDir, "wt");
    promptDir = join(tempDir, "prompts");
    await mkdir(promptDir, { recursive: true });

    store = new InMemoryStore();
    apiCalls = { tirion: 0, gate: 0, openPr: 0, mergePr: 0 };
    tirionResults = [];
    gateResults = ["OK"];
    reviewVerdict = "approve";
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  function createTestDeps(): FixDeps {
    const cfg = createTestConfig(worktreeRoot, cloneDir);
    let gateIndex = 0;
    let tirionIndex = 0;
    const model = scriptedModel({ id: "test-model", turns: [{ content: JSON.stringify({ verdict: reviewVerdict, reason: "ok" }) }] });
    const nextTirionResult = async (wt: string): Promise<TirionResult> => {
      const idx = tirionIndex++;
      if (idx < tirionResults.length) {
        return tirionResults[idx](wt);
      }
      // Default: write to src/a.py in worktree
      await appendFile(join(wt, "src/a.py"), "# fixed\n");
      return { status: "done", exitCode: 0, finalText: "ok", inputTokens: 1, outputTokens: 1, costUsd: 0.01 };
    };

    return {
      cfg,
      sonar: {
        waitForGate: () => {
          apiCalls.gate++;
          const result = gateResults[gateIndex++] ?? "OK";
          return Promise.resolve({ result, conditions: result === "ERROR" ? [{ metricKey: "x" }] : [] });
        },
      },
      github: {
        openPr: () => {
          apiCalls.openPr++;
          return Promise.resolve(7);
        },
        mergePr: () => {
          apiCalls.mergePr++;
          return Promise.resolve("merged");
        },
        addLabels: () => Promise.resolve(),
      },
      git,
      runTirion: async (opts: { cwd: string }) => {
        apiCalls.tirion++;
        const result = await nextTirionResult(opts.cwd);
        return result;
      },
      runTests: () => Promise.resolve({ passed: true, tail: "" }),
      store,
      model,
      log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } as unknown as import("pino").Logger,
      promptDir,
    };
  }

  it("happy path merges and records", async () => {
    const item = createTestItem();
    void store.updateItem(item.id, item);
    const deps = createTestDeps();
    const result = await runItem(item, deps);
    expect(result.status).toBe("succeeded");
    expect(result.steps.join(">")).toBe("input>prepare>fix>verify>review>decide_review>open_pr>gate>merge>final");
    expect(apiCalls.tirion).toBe(1);
    expect(apiCalls.openPr).toBe(1);
    expect(apiCalls.gate).toBe(1);
    expect(apiCalls.mergePr).toBe(1);
    const stored = store.getItem(item.id);
    expect(stored?.status).toBe("merged");
    expect(stored?.prNumber).toBe(7);
  });

  it("reviewer reject parks without opening a PR", async () => {
    reviewVerdict = "reject";
    const item = createTestItem();
    void store.updateItem(item.id, item);
    const deps = createTestDeps();
    const result = await runItem(item, deps);

    expect(result.status).toBe("succeeded");
    expect(result.steps.join(">")).toBe("input>prepare>fix>verify>review>decide_review>park_review>final");
    expect(apiCalls.tirion).toBe(1);
    expect(apiCalls.openPr).toBe(0);
    const stored = store.getItem(item.id);
    expect(stored?.status).toBe("parked");
    expect(stored?.parkReason).toContain("review rejected");
  });

  it("gate ERROR requeues with feedback, third failure parks", async () => {
    gateResults = ["ERROR", "ERROR", "ERROR"];

    const item = createTestItem();
    void store.updateItem(item.id, item);

    let deps = createTestDeps();
    let result = await runItem(item, deps);
    expect(result.status).toBe("succeeded");
    expect(result.steps.join(">")).toBe("input>prepare>fix>verify>review>decide_review>open_pr>gate>requeue>final");
    let stored = store.getItem(item.id);
    expect(stored?.attempts).toBe(1);
    expect(stored?.status).toBe("queued");
    expect(stored?.lastFeedback).toBeTruthy();

    void store.updateItem(item.id, { status: "queued" });
    deps = createTestDeps();
    result = await runItem(store.getItem(item.id) as WorkItem, deps);
    expect(result.status).toBe("succeeded");
    stored = store.getItem(item.id);
    expect(stored?.attempts).toBe(2);

    void store.updateItem(item.id, { status: "queued" });
    deps = createTestDeps();
    result = await runItem(store.getItem(item.id) as WorkItem, deps);
    expect(result.status).toBe("succeeded");
    stored = store.getItem(item.id);
    expect(stored?.status).toBe("parked");
    expect(stored?.parkReason).toContain("gate");
    expect(apiCalls.tirion).toBe(3);
  });

  it("verify failure parks", async () => {
    const item = createTestItem();
    void store.updateItem(item.id, item);
    // Pass a tirion result that touches a forbidden path
    tirionResults = [
      async (wt) => {
        await mkdir(join(wt, ".github"), { recursive: true });
        await appendFile(join(wt, ".github/x.yml"), "x: 1\n");
        return { status: "done", exitCode: 0, finalText: "ok", inputTokens: 1, outputTokens: 1, costUsd: 0.01 };
      },
    ];
    const deps = createTestDeps();
    const result = await runItem(item, deps);

    expect(result.status).toBe("succeeded");
    expect(result.steps).toContain("park_verify");
    expect(apiCalls.openPr).toBe(0);
    const stored = store.getItem(item.id);
    expect(stored?.status).toBe("parked");
  });

  it("resume from a mid-run checkpoint skips completed steps", async () => {
    gateResults = ["OK"];
    const item = createTestItem();
    void store.updateItem(item.id, item);
    let deps = createTestDeps();
    await runItem(item, deps);

    const cpList = store.getCheckpoints(item.id);
    const openPrCp = cpList.find(c => (c.checkpoint.completedNodeIds ?? []).includes("open_pr"));
    expect(openPrCp).toBeTruthy();
    if (!openPrCp) throw new Error("open_pr checkpoint not found");

    void store.updateItem(item.id, { status: "in_progress" });
    // Truncate to openPrCp to simulate SIGKILL right after open_pr
    store.truncateAfter(item.id, openPrCp);
    deps = createTestDeps();
    apiCalls.tirion = 0;
    apiCalls.openPr = 0;
    apiCalls.gate = 0;
    apiCalls.mergePr = 0;

    const result = await resumeOrRun(store.getItem(item.id) as WorkItem, deps);
    expect(result.resumed).toBe(true);
    expect(apiCalls.tirion).toBe(0);
    expect(apiCalls.openPr).toBe(0);
    expect(apiCalls.gate).toBe(1);
    expect(apiCalls.mergePr).toBe(1);
    expect(result.status).toBe("succeeded");
  });

  it("requeued item starts a fresh run", async () => {
    gateResults = ["ERROR"];
    const item = createTestItem();
    void store.updateItem(item.id, item);
    const deps = createTestDeps();
    const result = await runItem(item, deps);
    expect(result.status).toBe("succeeded");
    expect(store.getItem(item.id)?.attempts).toBe(1);

    void store.updateItem(item.id, { status: "queued" });
    const updatedItem = store.getItem(item.id) as WorkItem;
    apiCalls.tirion = 0;
    gateResults = ["OK"];
    const deps2 = createTestDeps();
    const result2 = await resumeOrRun(updatedItem, deps2);
    expect(result2.resumed).toBe(false);
    expect(apiCalls.tirion).toBe(1);
  });

  it("creates promptDir if it does not exist", async () => {
    // Use a temp directory that doesn't exist yet
    const newPromptDir = join(tempDir, "new-prompts-dir");
    expect(existsSync(newPromptDir)).toBe(false);

    const item = createTestItem();
    void store.updateItem(item.id, item);
    const cfg = createTestConfig(worktreeRoot, cloneDir);
    let gateIndex = 0;
    const model = scriptedModel({ id: "test-model", turns: [{ content: JSON.stringify({ verdict: "approve", reason: "ok" }) }] });

    const deps: FixDeps = {
      cfg,
      sonar: {
        waitForGate: () => {
          const result = gateResults[gateIndex++] ?? "OK";
          return Promise.resolve({ result, conditions: [] });
        },
      },
      github: {
        openPr: () => Promise.resolve(7),
        mergePr: () => Promise.resolve("merged"),
        addLabels: () => Promise.resolve(),
      },
      git,
      runTirion: async (opts: { cwd: string }) => {
        apiCalls.tirion++;
        await appendFile(join(opts.cwd, "src/a.py"), "# fixed\n");
        return { status: "done", exitCode: 0, finalText: "ok", inputTokens: 1, outputTokens: 1, costUsd: 0.01 };
      },
      runTests: () => Promise.resolve({ passed: true, tail: "" }),
      store,
      model,
      log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } as unknown as import("pino").Logger,
      promptDir: newPromptDir,
    };

    const result = await runItem(item, deps);
    expect(result.status).toBe("succeeded");
    // Directory should have been created
    expect(existsSync(newPromptDir)).toBe(true);
    // Prompt file should exist
    expect(existsSync(join(newPromptDir, "K1-a1.md"))).toBe(true);
  });

  it("approval-only rule does not merge, adds awaiting-approval label", async () => {
    const item = createTestItem({ rule: "python:S1763" });
    void store.updateItem(item.id, item);
    let mergePrCalled = false;
    let addLabelsCalledWith: string[] | null = null;
    
    const cfg = createTestConfig(worktreeRoot, cloneDir);
    cfg.rules.approvalOnly = ["python:S1763"];
    
    const deps: FixDeps = {
      cfg,
      sonar: {
        waitForGate: () => Promise.resolve({ result: "OK", conditions: [] }),
      },
      github: {
        openPr: () => {
          apiCalls.openPr++;
          return Promise.resolve(7);
        },
        mergePr: () => {
          mergePrCalled = true;
          return Promise.resolve("merged");
        },
        addLabels: (_prNumber: number, labels: string[]) => {
          addLabelsCalledWith = labels;
          return Promise.resolve();
        },
      },
      git,
      runTirion: async (opts: { cwd: string }) => {
        apiCalls.tirion++;
        await appendFile(join(opts.cwd, "src/a.py"), "# fixed\n");
        return { status: "done", exitCode: 0, finalText: "ok", inputTokens: 1, outputTokens: 1, costUsd: 0.01 };
      },
      runTests: () => Promise.resolve({ passed: true, tail: "" }),
      store,
      model: scriptedModel({ id: "test-model", turns: [{ content: JSON.stringify({ verdict: "approve", reason: "ok" }) }] }),
      log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } as unknown as import("pino").Logger,
      promptDir,
    };
    
    const result = await runItem(item, deps);
    expect(result.status).toBe("succeeded");
    expect(mergePrCalled).toBe(false);
    expect(addLabelsCalledWith).toContain("awaiting-approval");
    const stored = store.getItem(item.id);
    expect(stored?.status).toBe("parked");
    expect(stored?.parkReason).toContain("awaiting approval");
    expect(stored?.parkReason).toContain("PR #7");
  });

  it("allow-list rule merges as before", async () => {
    const item = createTestItem({ rule: "python:S4790" });
    void store.updateItem(item.id, item);
    let mergePrCalled = false;
    let mergePrResult: string | null = null;
    
    const cfg = createTestConfig(worktreeRoot, cloneDir);
    cfg.rules.approvalOnly = ["python:S1763"]; // python:S4790 is NOT in approvalOnly
    
    const deps: FixDeps = {
      cfg,
      sonar: {
        waitForGate: () => Promise.resolve({ result: "OK", conditions: [] }),
      },
      github: {
        openPr: () => {
          apiCalls.openPr++;
          return Promise.resolve(7);
        },
        mergePr: () => {
          mergePrCalled = true;
          mergePrResult = "merged";
          return Promise.resolve("merged");
        },
        addLabels: () => Promise.resolve(),
      },
      git,
      runTirion: async (opts: { cwd: string }) => {
        apiCalls.tirion++;
        await appendFile(join(opts.cwd, "src/a.py"), "# fixed\n");
        return { status: "done", exitCode: 0, finalText: "ok", inputTokens: 1, outputTokens: 1, costUsd: 0.01 };
      },
      runTests: () => Promise.resolve({ passed: true, tail: "" }),
      store,
      model: scriptedModel({ id: "test-model", turns: [{ content: JSON.stringify({ verdict: "approve", reason: "ok" }) }] }),
      log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } as unknown as import("pino").Logger,
      promptDir,
    };
    
    const result = await runItem(item, deps);
    expect(result.status).toBe("succeeded");
    expect(mergePrCalled).toBe(true);
    expect(mergePrResult).toBe("merged");
    const stored = store.getItem(item.id);
    expect(stored?.status).toBe("merged");
  });
});
