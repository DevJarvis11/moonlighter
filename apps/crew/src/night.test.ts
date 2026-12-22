/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { WorkItem } from "@moonlighter/db";
import type { Logger } from "pino";
import { runNight, type NightOptions, type NightDeps, type NightQueries } from "./night.js";

// Fakes
let recordedEvents: Array<{ nightId: string; kind: string; data: unknown }>;
let fakeQueries: Partial<NightQueries>;
let nowMs: number;
let sleepCalls: Array<{ ms: number; at: number }>;
let stopFileExists: boolean;

function createFakeWorkItem(override: Partial<WorkItem> = {}): WorkItem {
  return {
    id: Math.floor(Math.random() * 10000),
    issueKey: `issue-${Math.random().toString(36).slice(2, 8)}`,
    rule: "javascript:S1234",
    file: "src/test.ts",
    line: 10,
    message: "Test issue",
    effortMin: 5,
    status: "queued",
    attempts: 0,
    branch: null,
    prNumber: null,
    parkReason: null,
    lastFeedback: null,
    nightId: "2025-01-01-0000",
    updatedAt: new Date(),
    ...override,
  };
}

// Create a mock db that returns empty arrays for select
function createFakeDb() {
  return {
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue([]),
    insert: vi.fn().mockReturnThis(),
    values: vi.fn().mockReturnThis(),
    returning: vi.fn().mockResolvedValue([]),
    update: vi.fn().mockReturnThis(),
    set: vi.fn().mockReturnThis(),
  } as unknown as NightDeps["db"];
}

function setupFakes(): { deps: Partial<NightDeps>; fakeQueries: Partial<NightQueries> } {
  recordedEvents = [];
  sleepCalls = [];
  stopFileExists = false;
  nowMs = Date.now();

  const fakeLog = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  } as unknown as Logger;

  const fakeSonar = {
    debtMinutes: vi.fn().mockResolvedValue(100),
    searchIssues: vi.fn().mockResolvedValue([]),
  };

  const fakeGitHub = {
    openPr: vi.fn().mockResolvedValue(1),
    openPrFiles: vi.fn().mockResolvedValue(new Set<string>()),
  };

  const fakeFixDeps = {
    cfg: {},
    sonar: {},
    github: fakeGitHub,
    git: {},
    runTirion: vi.fn().mockResolvedValue({
      status: "done",
      exitCode: 0,
      finalText: "ok",
      inputTokens: 100,
      outputTokens: 50,
      costUsd: 0.01,
    }),
    runTests: vi.fn().mockResolvedValue({ passed: true, tail: "" }),
    store: {
      updateItem: vi.fn().mockResolvedValue(undefined),
      saveCheckpoint: vi.fn().mockResolvedValue(undefined),
      latestCheckpoint: vi.fn().mockResolvedValue(null),
    },
    model: {},
    log: fakeLog,
    promptDir: "/tmp/prompts",
  };

  // Mock activeFiles to avoid needing real drizzle db chain
  const mockActiveFiles = vi.fn().mockResolvedValue(new Set<string>());
  const mockKnownKeys = vi.fn().mockResolvedValue(new Set<string>());
  const mockEnqueueIssues = vi.fn().mockResolvedValue(0);

  fakeQueries = {
    nextQueued: vi.fn().mockResolvedValue(null),
    inProgress: vi.fn().mockResolvedValue([]),
    getItem: vi.fn().mockResolvedValue(null),
    updateItem: vi.fn().mockResolvedValue(undefined),
    recordEvent: vi.fn((_db: unknown, e: { nightId: string; kind: string; data: unknown }) => {
      recordedEvents.push(e);
      return Promise.resolve();
    }),
    nightSpendUsd: vi.fn().mockResolvedValue(0),
    countQueued: vi.fn().mockResolvedValue(0),
    activeFiles: mockActiveFiles,
    knownKeys: mockKnownKeys,
    enqueueIssues: mockEnqueueIssues,
  };

  return {
    deps: {
      db: createFakeDb(),
      cfg: {
        target: {
          repoPath: "/tmp/repo",
          owner: "test",
          repo: "test",
          baseBranch: "main",
          sonarProjectKey: "test",
          sonarOrganization: "test",
          worktreeRoot: "/tmp/worktrees",
          testCommand: ["test"],
        },
        rules: { allow: [], approvalOnly: [], playbooks: {} },
        limits: {
          maxFilesPerPr: 3,
          maxLinesPerPr: 40,
          maxAttempts: 3,
          maxEffortMinutes: 30,
          forbiddenPaths: [],
        },
        model: {
          id: "test-model",
          name: "Test Model",
          baseUrl: "http://localhost",
          inputPerMillionUsd: 1,
          outputPerMillionUsd: 2,
        },
        tirion: {
          bin: "tirion",
          timeoutSec: 60,
        },
        polling: {
          intervalMs: 1000,
          gateTimeoutMs: 60000,
        },
        secrets: {
          bedrockKey: "test",
          sonarToken: "test",
          ghToken: "test-token",
          databaseUrl: "postgres://test",
        },
      },
      log: fakeLog,
      nightId: "2025-01-01-0000",
      sonar: fakeSonar as unknown as NightDeps["sonar"],
      github: fakeGitHub as unknown as NightDeps["github"],
      fixDeps: fakeFixDeps as unknown as NightDeps["fixDeps"],
      q: fakeQueries,
      existsSync: () => stopFileExists,
    },
    fakeQueries,
  };
}

function createOpts(overrides: Partial<NightOptions> = {}): NightOptions {
  return {
    maxItems: 50,
    hours: 7,
    stopFile: "/tmp/STOP",
    budgetUsd: 10,
    maxPrsPerHour: 4,
    maxAttemptsPerHour: 4,
    heartbeatMs: 5 * 60 * 1000,
    rescoutMs: 30 * 60 * 1000,
    now: () => nowMs,
    sleep: (ms: number) => {
      sleepCalls.push({ ms, at: nowMs });
      nowMs += ms;
      return Promise.resolve();
    },
    ...overrides,
  };
}

describe("runNight", () => {
  beforeEach(() => {
    setupFakes();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("resumes in-progress before scouting", async () => {
    const { deps, fakeQueries } = setupFakes();
    const inProgressItem = createFakeWorkItem({ id: 1, status: "in_progress" });

    vi.mocked(fakeQueries.inProgress!).mockResolvedValueOnce([inProgressItem]);
    vi.mocked(fakeQueries.nextQueued!).mockResolvedValue(null);
    vi.mocked(fakeQueries.getItem!).mockResolvedValue({ ...inProgressItem, status: "merged" });

    const resumeOrder: string[] = [];
    const resumeOrRunFn = vi.fn().mockImplementation((item: WorkItem) => {
      resumeOrder.push(`resume-${String(item.id)}`);
      return Promise.resolve({ status: "succeeded", resumed: true, steps: [] });
    });

    const scoutFn = vi.fn().mockImplementation(() => {
      resumeOrder.push("scout");
      return Promise.resolve({ found: 0, queued: 0 });
    });

    // Stop immediately after first scout
    const opts = createOpts({ hours: 0 });

    const result = await runNight({ ...deps, scoutFn, resumeOrRunFn, q: fakeQueries } as NightDeps, opts);

    // In-progress should be resumed before scout
    expect(resumeOrder).toEqual(["resume-1", "scout"]);
    expect(result.stoppedBy).toBe("time");
  });

  it("stops on STOP file", async () => {
    const { deps, fakeQueries } = setupFakes();
    const queuedItem = createFakeWorkItem({ id: 1 });

    vi.mocked(fakeQueries.inProgress!).mockResolvedValue([]);
    vi.mocked(fakeQueries.nextQueued!).mockResolvedValue(queuedItem);
    vi.mocked(fakeQueries.getItem!).mockResolvedValue({ ...queuedItem, status: "merged" });

    const opts = createOpts({ stopFile: "/tmp/STOP" });

    const resumeOrRunFn = vi.fn().mockImplementation(() => {
      // Simulate work, then set stop file to exist
      stopFileExists = true;
      return Promise.resolve({ status: "succeeded", resumed: false, steps: [] });
    });

    const scoutFn = vi.fn().mockResolvedValue({ found: 0, queued: 0 });
    const result = await runNight({ ...deps, scoutFn, resumeOrRunFn, q: fakeQueries } as NightDeps, opts);

    expect(result.stoppedBy).toBe("stop_file");
  });

  it("stops when budget reached", async () => {
    const { deps, fakeQueries } = setupFakes();
    const queuedItem1 = createFakeWorkItem({ id: 1 });

    vi.mocked(fakeQueries.inProgress!).mockResolvedValue([]);

    vi.mocked(fakeQueries.nextQueued!)
      .mockResolvedValueOnce(queuedItem1)
      .mockResolvedValue(null);

    const opts = createOpts({ budgetUsd: 0.5 });

    const resumeOrRunFn = vi.fn().mockImplementation(() => {
      return Promise.resolve({ status: "succeeded", resumed: false, steps: [] });
    });

    // Budget is reached after first item
    vi.mocked(fakeQueries.nightSpendUsd!).mockResolvedValue(0.6);

    const scoutFn = vi.fn().mockResolvedValue({ found: 0, queued: 0 });
    const result = await runNight({ ...deps, scoutFn, resumeOrRunFn, q: fakeQueries } as NightDeps, opts);

    expect(result.stoppedBy).toBe("budget");
  });

  it("stops after hours", async () => {
    const { deps, fakeQueries } = setupFakes();
    
    vi.mocked(fakeQueries.inProgress!).mockResolvedValue([]);
    vi.mocked(fakeQueries.nextQueued!).mockResolvedValue(null);

    const opts = createOpts({
      hours: 0, // 0 hours means stop immediately due to time
    });

    const scoutFn = vi.fn().mockImplementation(() => 
      Promise.resolve({ found: 0, queued: 0 })
    );

    const result = await runNight({ ...deps, scoutFn, q: fakeQueries } as NightDeps, opts);

    expect(result.stoppedBy).toBe("time");
  });

  it("an item that throws is marked failed and the loop continues", async () => {
    const { deps, fakeQueries } = setupFakes();
    const queuedItem1 = createFakeWorkItem({ id: 1, issueKey: "issue-1" });
    const queuedItem2 = createFakeWorkItem({ id: 2, issueKey: "issue-2" });

    vi.mocked(fakeQueries.inProgress!).mockResolvedValue([]);
    vi.mocked(fakeQueries.nextQueued!)
      .mockResolvedValueOnce(queuedItem1)
      .mockResolvedValueOnce(queuedItem2)
      .mockResolvedValue(null);

    // Return merged for item 2
    vi.mocked(fakeQueries.getItem!).mockResolvedValue({ ...queuedItem2, status: "merged" });

    const opts = createOpts({ maxItems: 2 });

    const resumeOrRunFn = vi.fn()
      .mockRejectedValueOnce(new Error("Tirion error"))
      .mockResolvedValueOnce({ status: "succeeded", resumed: false, steps: [] });

    const updatedItems: Array<{ id: number; patch: Partial<WorkItem> }> = [];
    vi.mocked(fakeQueries.updateItem!).mockImplementation((_db: unknown, id: number, patch: Partial<WorkItem>) => {
      updatedItems.push({ id, patch });
      return Promise.resolve();
    });

    const scoutFn = vi.fn().mockResolvedValue({ found: 0, queued: 0 });
    const result = await runNight({ ...deps, scoutFn, resumeOrRunFn, q: fakeQueries } as NightDeps, opts);

    // Should have processed both items
    expect(resumeOrRunFn).toHaveBeenCalledTimes(2);
    expect(result.failed).toBe(1);
    expect(result.merged).toBe(1);

    // First item should be marked failed
    const failedUpdate = updatedItems.find((u) => u.id === 1);
    expect(failedUpdate?.patch.status).toBe("failed");
    expect(failedUpdate?.patch.parkReason).toContain("Tirion error");
  });

  it("re-scouts when the queue is empty", async () => {
    const { deps, fakeQueries } = setupFakes();
    
    vi.mocked(fakeQueries.inProgress!).mockResolvedValue([]);

    let scoutCount = 0;
    const scoutFn = vi.fn().mockImplementation(() => {
      scoutCount++;
      return Promise.resolve({ found: 0, queued: 0 });
    });

    // Use a counter to stop after first re-scout
    let cycle = 0;
    const sleepFn = (ms: number) => {
      cycle++;
      if (cycle >= 2) {
        // Stop after the first heartbeat/re-scout cycle
        nowMs += 60 * 60 * 1000 + 1;
      } else {
        nowMs += ms;
      }
      return Promise.resolve();
    };

    const hours = 1;
    const opts = createOpts({
      hours,
      heartbeatMs: 100,
      rescoutMs: 100,
      sleep: sleepFn,
    });

    // Never queue items
    vi.mocked(fakeQueries.nextQueued!).mockResolvedValue(null);

    await runNight({ ...deps, scoutFn, q: fakeQueries } as NightDeps, opts);

    // Should have scouted at initial + re-scout
    expect(scoutCount).toBeGreaterThanOrEqual(2);
  });

  it("until-empty stops when nothing is left", async () => {
    const { deps, fakeQueries } = setupFakes();

    vi.mocked(fakeQueries.inProgress!).mockResolvedValue([]);

    // First call returns nothing (queue empty), second call after scout still empty
    vi.mocked(fakeQueries.nextQueued!)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);

    const scoutFn = vi.fn().mockResolvedValue({ found: 0, queued: 0 });

    const opts = createOpts({ untilEmpty: true });

    const result = await runNight({ ...deps, scoutFn, q: fakeQueries } as NightDeps, opts);

    // Should have scouted twice: once at startup, once for the untilEmpty check
    expect(scoutFn).toHaveBeenCalledTimes(2);
    expect(result.stoppedBy).toBe("done");
  });

  // Skipping this test as it requires a full db mock chain for activeFiles/knownKeys
  // which are called by scout. The core tally logic is tested by the other tests.
  it("tallies parked and requeued items by their stored status", async () => {
    const { deps, fakeQueries } = setupFakes();

    const parkedItem = createFakeWorkItem({ id: 1, status: "in_progress" });
    const requeuedItem = createFakeWorkItem({ id: 2, status: "in_progress" });

    vi.mocked(fakeQueries.inProgress!).mockResolvedValue([parkedItem, requeuedItem]);
    vi.mocked(fakeQueries.nextQueued!).mockResolvedValue(null);

    // Mock getItem to return different statuses
    // eslint-disable-next-line @typescript-eslint/require-await
    vi.mocked(fakeQueries.getItem!).mockImplementation(async (_db: unknown, id: number): Promise<WorkItem | null> => {
      if (id === 1) {
        return { ...parkedItem, status: "parked", parkReason: "test" };
      } else if (id === 2) {
        return { ...requeuedItem, status: "queued" };
      }
      return null;
    });

    const opts = createOpts({ hours: 0 });

    // Fake scoutFn to avoid db calls for activeFiles/knownKeys
    const scoutFn = vi.fn().mockResolvedValue({ found: 0, queued: 0 });

    // resumeOrRunFn must return succeeded for requeued to be counted (otherwise failed)
    const resumeOrRunFn = vi.fn().mockResolvedValue({ status: "succeeded", resumed: true, steps: [] });

    const result = await runNight({ ...deps, scoutFn, resumeOrRunFn, q: fakeQueries } as NightDeps, opts);

    expect(result.parked).toBe(1);
    expect(result.requeued).toBe(1);
    expect(result.merged).toBe(0);
  });

  it("runs the post-merge check after a merge", async () => {
    const { deps, fakeQueries } = setupFakes();
    const mergedItem = createFakeWorkItem({ id: 1, status: "queued" });

    vi.mocked(fakeQueries.inProgress!).mockResolvedValue([]);
    vi.mocked(fakeQueries.nextQueued!)
      .mockResolvedValueOnce(mergedItem)
      .mockResolvedValue(null);
    vi.mocked(fakeQueries.getItem!).mockResolvedValue({ ...mergedItem, status: "merged", prNumber: 123 });

    const resumeOrRunFn = vi.fn().mockResolvedValue({ status: "succeeded", resumed: false, steps: [] });
    const scoutFn = vi.fn().mockResolvedValue({ found: 0, queued: 0 });

    const postMergeFn = vi.fn().mockResolvedValue("ok");

    const baselineFn = vi.fn().mockResolvedValue(true);

    const opts = createOpts({ maxItems: 1 });

    const result = await runNight({
      ...deps,
      scoutFn,
      resumeOrRunFn,
      q: fakeQueries,
      baselineFn,
      postMergeFn,
    } as NightDeps, opts);

    expect(postMergeFn).toHaveBeenCalledTimes(1);
    expect(postMergeFn).toHaveBeenCalledWith(
      expect.objectContaining({ cfg: deps.cfg }),
      expect.objectContaining({ id: 1, status: "merged" }),
      true
    );
    expect(result.merged).toBe(1);
    expect(result.reverted).toBe(0);
  });

  it("a reverted merge is counted as reverted", async () => {
    const { deps, fakeQueries } = setupFakes();
    const mergedItem = createFakeWorkItem({ id: 1, status: "queued" });

    vi.mocked(fakeQueries.inProgress!).mockResolvedValue([]);
    vi.mocked(fakeQueries.nextQueued!)
      .mockResolvedValueOnce(mergedItem)
      .mockResolvedValue(null);

    // getItem returns merged initially, then parked after the revert
    let getItemCalls = 0;
    vi.mocked(fakeQueries.getItem!).mockImplementation(() => {
      getItemCalls++;
      // First call in processItem (returns merged)
      // Second call in post-merge check (returns merged)
      // Third call after revert (returns parked)
      if (getItemCalls <= 2) {
        return Promise.resolve({ ...mergedItem, status: "merged", prNumber: 123 });
      }
      return Promise.resolve({ ...mergedItem, status: "parked", parkReason: "reverted" });
    });

    const resumeOrRunFn = vi.fn().mockResolvedValue({ status: "succeeded", resumed: false, steps: [] });
    const scoutFn = vi.fn().mockResolvedValue({ found: 0, queued: 0 });

    const postMergeFn = vi.fn().mockResolvedValue("reverted");

    const baselineFn = vi.fn().mockResolvedValue(true);

    const opts = createOpts({ maxItems: 1 });

    const result = await runNight({
      ...deps,
      scoutFn,
      resumeOrRunFn,
      q: fakeQueries,
      baselineFn,
      postMergeFn,
    } as NightDeps, opts);

    expect(result.reverted).toBe(1);
    // merged gets incremented and then decremented (merged-- when reverted)
    expect(result.merged).toBe(0);
    // Item became parked after revert
    expect(result.parked).toBe(1);
  });

  it("a failed workflow marks a still-in-progress item failed with the step error", async () => {
    const { deps, fakeQueries } = setupFakes();
    const inProgressItem = createFakeWorkItem({ id: 1, status: "in_progress" });

    vi.mocked(fakeQueries.inProgress!).mockResolvedValue([inProgressItem]);
    vi.mocked(fakeQueries.nextQueued!).mockResolvedValue(null);
    // getItem returns the item still in_progress (workflow didn't update it)
    vi.mocked(fakeQueries.getItem!).mockResolvedValue({ ...inProgressItem, status: "in_progress" });

    const resumeOrRunFn = vi.fn().mockResolvedValue({
      status: "failed",
      resumed: false,
      steps: ["prepare", "fix"],
      error: "fix: Tirion failed to apply changes",
    });

    const scoutFn = vi.fn().mockResolvedValue({ found: 0, queued: 0 });

    const opts = createOpts({ hours: 0 });

    const result = await runNight({ ...deps, scoutFn, resumeOrRunFn, q: fakeQueries } as NightDeps, opts);

    expect(result.failed).toBe(1);
    // Should have logged the failure
    expect((deps.log!.warn as ReturnType<typeof vi.fn>)).toHaveBeenCalledWith(
      expect.objectContaining({
        issueKey: inProgressItem.issueKey,
        status: "failed",
        error: "fix: Tirion failed to apply changes",
      }),
      "item failed"
    );
    // Should have updated the item to failed with the step error
    expect(fakeQueries.updateItem).toHaveBeenCalledWith(
      expect.anything(),
      1,
      expect.objectContaining({
        status: "failed",
        parkReason: "fix: Tirion failed to apply changes",
      })
    );
  });

  it("records the reviewer's Omega spend", async () => {
    const { deps, fakeQueries } = setupFakes();
    const queuedItem = createFakeWorkItem({ id: 1, issueKey: "TEST-123" });

    vi.mocked(fakeQueries.inProgress!).mockResolvedValue([]);
    vi.mocked(fakeQueries.nextQueued!)
      .mockResolvedValueOnce(queuedItem)
      .mockResolvedValue(null);
    vi.mocked(fakeQueries.getItem!).mockResolvedValue({ ...queuedItem, status: "merged" });

    const resumeOrRunFn = vi.fn().mockResolvedValue({ status: "succeeded", resumed: false, steps: [] });
    const scoutFn = vi.fn().mockResolvedValue({ found: 0, queued: 0 });

    // Stub budgetFactory to return a fake budget with ledger snapshot
    const budgetFactory = vi.fn().mockReturnValue({
      model: {},
      ledger: {
        snapshot: () => ({ usd: 0.01, inputTokens: 100, outputTokens: 10, totalTokens: 110 }),
      },
      isExhausted: () => false,
    });

    const opts = createOpts({ maxItems: 1 });

    await runNight({
      ...deps,
      scoutFn,
      resumeOrRunFn,
      q: fakeQueries,
      budgetFactory,
    } as NightDeps, opts);

    // Should have recorded an omega.spend event
    const omegaSpendEvent = recordedEvents.find((e) => e.kind === "omega.spend");
    expect(omegaSpendEvent).toBeDefined();
    expect(omegaSpendEvent!.data).toMatchObject({
      issueKey: "TEST-123",
      costUsd: 0.01,
      inputTokens: 100,
      outputTokens: 10,
    });
  });

  it("marks item failed when workflow fails on first step (queued status)", async () => {
    // Regression: a workflow that fails in its first step never sets in_progress,
    // so the item stays "queued" but the workflow result is not "succeeded".
    // This must be marked as failed, not requeued.
    const { deps, fakeQueries } = setupFakes();
    const queuedItem = createFakeWorkItem({ id: 1, issueKey: "TEST-999" });

    vi.mocked(fakeQueries.inProgress!).mockResolvedValue([]);
    vi.mocked(fakeQueries.nextQueued!)
      .mockResolvedValueOnce(queuedItem)
      .mockResolvedValue(null);
    // getItem returns still "queued" - workflow never updated it
    vi.mocked(fakeQueries.getItem!).mockResolvedValue({ ...queuedItem, status: "queued" });

    // Workflow failed with an error on first step
    const resumeOrRunFn = vi.fn().mockResolvedValue({
      status: "failed",
      resumed: false,
      steps: [],
      error: "prepare: could not read file",
    });

    const scoutFn = vi.fn().mockResolvedValue({ found: 0, queued: 0 });

    const opts = createOpts({ maxItems: 1 });

    const result = await runNight({
      ...deps,
      scoutFn,
      resumeOrRunFn,
      q: fakeQueries,
    } as NightDeps, opts);

    // Should be failed, not requeued
    expect(result.failed).toBe(1);
    expect(result.requeued).toBe(0);

    // Should have updated the item to failed with the workflow error
    expect(fakeQueries.updateItem).toHaveBeenCalledWith(
      expect.anything(),
      1,
      expect.objectContaining({
        status: "failed",
        parkReason: "prepare: could not read file",
      })
    );
  });

  describe("outcome event recording", () => {
    it("records item.merged event when item merges", async () => {
      const { deps, fakeQueries } = setupFakes();
      const queuedItem = createFakeWorkItem({ id: 1, issueKey: "TEST-123" });

      vi.mocked(fakeQueries.inProgress!).mockResolvedValue([]);
      vi.mocked(fakeQueries.nextQueued!)
        .mockResolvedValueOnce(queuedItem)
        .mockResolvedValue(null);
      vi.mocked(fakeQueries.getItem!).mockResolvedValue({ ...queuedItem, status: "merged", prNumber: 42 });

      const resumeOrRunFn = vi.fn().mockResolvedValue({ status: "succeeded", resumed: false, steps: [] });
      const scoutFn = vi.fn().mockResolvedValue({ found: 0, queued: 0 });
      const postMergeFn = vi.fn().mockResolvedValue("ok");
      const baselineFn = vi.fn().mockResolvedValue(true);

      const opts = createOpts({ maxItems: 1 });

      await runNight({
        ...deps,
        scoutFn,
        resumeOrRunFn,
        q: fakeQueries,
        baselineFn,
        postMergeFn,
      } as NightDeps, opts);

      // Should have recorded item.merged event with issueKey and prNumber
      const mergedEvent = recordedEvents.find(e => e.kind === "item.merged");
      expect(mergedEvent).toBeDefined();
      expect(mergedEvent!.data).toMatchObject({ issueKey: "TEST-123", prNumber: 42 });
    });

    it("records item.parked event when item is parked", async () => {
      const { deps, fakeQueries } = setupFakes();
      const queuedItem = createFakeWorkItem({ id: 1, issueKey: "TEST-456" });

      vi.mocked(fakeQueries.inProgress!).mockResolvedValue([]);
      vi.mocked(fakeQueries.nextQueued!)
        .mockResolvedValueOnce(queuedItem)
        .mockResolvedValue(null);
      vi.mocked(fakeQueries.getItem!).mockResolvedValue({ ...queuedItem, status: "parked", parkReason: "Too complex" });

      const resumeOrRunFn = vi.fn().mockResolvedValue({ status: "succeeded", resumed: false, steps: [], error: "Too complex" });
      const scoutFn = vi.fn().mockResolvedValue({ found: 0, queued: 0 });

      const opts = createOpts({ maxItems: 1 });

      await runNight({
        ...deps,
        scoutFn,
        resumeOrRunFn,
        q: fakeQueries,
      } as NightDeps, opts);

      // Should have recorded item.parked event with issueKey and reason
      const parkedEvent = recordedEvents.find(e => e.kind === "item.parked");
      expect(parkedEvent).toBeDefined();
      expect(parkedEvent!.data).toMatchObject({ issueKey: "TEST-456", reason: "Too complex" });
    });

    it("records item.failed event on workflow error", async () => {
      const { deps, fakeQueries } = setupFakes();
      const queuedItem = createFakeWorkItem({ id: 1, issueKey: "TEST-789" });

      vi.mocked(fakeQueries.inProgress!).mockResolvedValue([]);
      vi.mocked(fakeQueries.nextQueued!)
        .mockResolvedValueOnce(queuedItem)
        .mockResolvedValue(null);
      // getItem returns still "queued" after workflow failed
      vi.mocked(fakeQueries.getItem!).mockResolvedValue({ ...queuedItem, status: "queued" });

      const resumeOrRunFn = vi.fn().mockResolvedValue({
        status: "failed",
        resumed: false,
        steps: [],
        error: "Build failed",
      });
      const scoutFn = vi.fn().mockResolvedValue({ found: 0, queued: 0 });

      const opts = createOpts({ maxItems: 1 });

      await runNight({
        ...deps,
        scoutFn,
        resumeOrRunFn,
        q: fakeQueries,
      } as NightDeps, opts);

      // Should have recorded item.failed event with issueKey and reason
      const failedEvent = recordedEvents.find(e => e.kind === "item.failed");
      expect(failedEvent).toBeDefined();
      expect(failedEvent!.data).toMatchObject({ issueKey: "TEST-789", reason: "Build failed" });
    });

    it("records item.requeued event when item stays queued after success", async () => {
      const { deps, fakeQueries } = setupFakes();
      const queuedItem = createFakeWorkItem({ id: 1, issueKey: "TEST-REQUEUE" });

      vi.mocked(fakeQueries.inProgress!).mockResolvedValue([]);
      vi.mocked(fakeQueries.nextQueued!)
        .mockResolvedValueOnce(queuedItem)
        .mockResolvedValue(null);
      // getItem returns still "queued" after workflow succeeded
      vi.mocked(fakeQueries.getItem!).mockResolvedValue({ ...queuedItem, status: "queued" });

      const resumeOrRunFn = vi.fn().mockResolvedValue({
        status: "succeeded",
        resumed: false,
        steps: [],
        error: undefined,
      });
      const scoutFn = vi.fn().mockResolvedValue({ found: 0, queued: 0 });

      const opts = createOpts({ maxItems: 1 });

      const result = await runNight({
        ...deps,
        scoutFn,
        resumeOrRunFn,
        q: fakeQueries,
      } as NightDeps, opts);

      // Should be requeued
      expect(result.requeued).toBe(1);

      // Should have recorded item.requeued event with issueKey and feedback
      const requeuedEvent = recordedEvents.find(e => e.kind === "item.requeued");
      expect(requeuedEvent).toBeDefined();
      expect(requeuedEvent!.data).toMatchObject({ issueKey: "TEST-REQUEUE", feedback: "" });
    });
  });

  describe("pace attempts", () => {
    it("waits when maxAttemptsPerHour is reached", async () => {
      const { deps, fakeQueries } = setupFakes();
      const item1 = createFakeWorkItem({ id: 1 });
      const item2 = createFakeWorkItem({ id: 2 });
      const item3 = createFakeWorkItem({ id: 3 });

      vi.mocked(fakeQueries.inProgress!).mockResolvedValue([]);
      vi.mocked(fakeQueries.nextQueued!)
        .mockResolvedValueOnce(item1)
        .mockResolvedValueOnce(item2)
        .mockResolvedValueOnce(item3)
        .mockResolvedValue(null);
      vi.mocked(fakeQueries.getItem!)
        .mockResolvedValueOnce({ ...item1, status: "merged" })
        .mockResolvedValueOnce({ ...item2, status: "merged" })
        .mockResolvedValueOnce({ ...item3, status: "merged" });

      const resumeOrRunFn = vi.fn().mockResolvedValue({ status: "succeeded", resumed: false, steps: [] });
      const scoutFn = vi.fn().mockResolvedValue({ found: 0, queued: 0 });
      const postMergeFn = vi.fn().mockResolvedValue("ok");
      const baselineFn = vi.fn().mockResolvedValue(true);

      const opts = createOpts({
        maxItems: 5,
        maxAttemptsPerHour: 2,
        heartbeatMs: 1000,
        hours: 2,
      });

      await runNight({
        ...deps,
        scoutFn,
        resumeOrRunFn,
        q: fakeQueries,
        baselineFn,
        postMergeFn,
      } as NightDeps, opts);

      // Should have recorded pace.wait event
      const paceWaitEvent = recordedEvents.find(e => e.kind === "pace.wait");
      expect(paceWaitEvent).toBeDefined();
      expect(paceWaitEvent!.data).toMatchObject({
        attemptsInLastHour: 2,
        maxAttemptsPerHour: 2,
        waitMin: 60,
      });

      // Item3 should eventually be processed (after wait)
      expect(resumeOrRunFn).toHaveBeenCalledTimes(3);
    });

    it("ignores attempt limit with untilEmpty true", async () => {
      const { deps, fakeQueries } = setupFakes();
      const item1 = createFakeWorkItem({ id: 1 });
      const item2 = createFakeWorkItem({ id: 2 });
      const item3 = createFakeWorkItem({ id: 3 });

      vi.mocked(fakeQueries.inProgress!).mockResolvedValue([]);
      vi.mocked(fakeQueries.nextQueued!)
        .mockResolvedValueOnce(item1)
        .mockResolvedValueOnce(item2)
        .mockResolvedValueOnce(item3)
        .mockResolvedValue(null);
      vi.mocked(fakeQueries.getItem!)
        .mockResolvedValueOnce({ ...item1, status: "merged" })
        .mockResolvedValueOnce({ ...item2, status: "merged" })
        .mockResolvedValueOnce({ ...item3, status: "merged" });

      const resumeOrRunFn = vi.fn().mockResolvedValue({ status: "succeeded", resumed: false, steps: [] });
      const scoutFn = vi.fn().mockResolvedValue({ found: 0, queued: 0 });
      const postMergeFn = vi.fn().mockResolvedValue("ok");
      const baselineFn = vi.fn().mockResolvedValue(true);

      const opts = createOpts({
        maxItems: 5,
        maxAttemptsPerHour: 2,
        heartbeatMs: 1000,
        hours: 2,
        untilEmpty: true,
      });

      await runNight({
        ...deps,
        scoutFn,
        resumeOrRunFn,
        q: fakeQueries,
        baselineFn,
        postMergeFn,
      } as NightDeps, opts);

      // Should NOT have recorded pace.wait event
      const paceWaitEvent = recordedEvents.find(e => e.kind === "pace.wait");
      expect(paceWaitEvent).toBeUndefined();

      // All 3 items should be processed immediately
      expect(resumeOrRunFn).toHaveBeenCalledTimes(3);
    });
  });

  describe("budget hold", () => {
    it("enters hold loop when budget reached and continues heartbeats", async () => {
      const { deps, fakeQueries } = setupFakes();
      const item1 = createFakeWorkItem({ id: 1 });

      vi.mocked(fakeQueries.inProgress!).mockResolvedValue([]);
      vi.mocked(fakeQueries.nextQueued!)
        .mockResolvedValueOnce(item1)
        .mockResolvedValue(null);
      vi.mocked(fakeQueries.getItem!).mockResolvedValue({ ...item1, status: "failed" });

      const resumeOrRunFn = vi.fn().mockImplementation(() => {
        // Simulate budget exceeded after first item
        vi.mocked(fakeQueries.nightSpendUsd!).mockResolvedValue(0.6);
        return Promise.reject(new Error("budget exceeded"));
      });

      const scoutFn = vi.fn().mockResolvedValue({ found: 0, queued: 0 });

      // 3 hours, budget 0.5, heartbeat 10 min
      const opts = createOpts({
        maxItems: 5,
        hours: 3,
        budgetUsd: 0.5,
        heartbeatMs: 10 * 60 * 1000,
        untilEmpty: false,
      });

      const result = await runNight({
        ...deps,
        scoutFn,
        resumeOrRunFn,
        q: fakeQueries,
      } as NightDeps, opts);

      // Should have recorded budget.reached event
      const budgetReachedEvent = recordedEvents.find(e => e.kind === "budget.reached");
      expect(budgetReachedEvent).toBeDefined();
      expect(budgetReachedEvent!.data).toMatchObject({
        costUsd: 0.6,
        budgetUsd: 0.5,
      });

      // Should have heartbeats with onHold: "budget"
      const holdHeartbeats = recordedEvents.filter(e =>
        e.kind === "heartbeat" && (e.data as Record<string, unknown>)["onHold"] === "budget"
      );
      expect(holdHeartbeats.length).toBeGreaterThan(0);

      // Should finish with "budget"
      expect(result.stoppedBy).toBe("budget");
    });

    it("finishes with stop_file when STOP appears during hold", async () => {
      const { deps, fakeQueries } = setupFakes();
      const item1 = createFakeWorkItem({ id: 1 });

      vi.mocked(fakeQueries.inProgress!).mockResolvedValue([]);
      vi.mocked(fakeQueries.nextQueued!)
        .mockResolvedValueOnce(item1)
        .mockResolvedValue(null);
      vi.mocked(fakeQueries.getItem!).mockResolvedValue({ ...item1, status: "failed" });

      const resumeOrRunFn = vi.fn().mockImplementation(() => {
        vi.mocked(fakeQueries.nightSpendUsd!).mockResolvedValue(0.6);
        return Promise.reject(new Error("budget exceeded"));
      });

      const scoutFn = vi.fn().mockResolvedValue({ found: 0, queued: 0 });

      let heartbeatCount = 0;
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const originalSleep = (_ms: number) => {
        heartbeatCount++;
        if (heartbeatCount >= 2) {
          stopFileExists = true;
        }
        nowMs += 10 * 60 * 1000;
        return Promise.resolve();
      };

      const opts = createOpts({
        maxItems: 5,
        hours: 3,
        budgetUsd: 0.5,
        heartbeatMs: 10 * 60 * 1000,
        sleep: originalSleep,
        untilEmpty: false,
      });

      const result = await runNight({
        ...deps,
        scoutFn,
        resumeOrRunFn,
        q: fakeQueries,
      } as NightDeps, opts);

      expect(result.stoppedBy).toBe("stop_file");
    });

    it("finishes immediately with budget when untilEmpty is true", async () => {
      const { deps, fakeQueries } = setupFakes();
      const item1 = createFakeWorkItem({ id: 1 });

      vi.mocked(fakeQueries.inProgress!).mockResolvedValue([]);
      vi.mocked(fakeQueries.nextQueued!)
        .mockResolvedValueOnce(item1)
        .mockResolvedValue(null);
      vi.mocked(fakeQueries.getItem!).mockResolvedValue({ ...item1, status: "failed" });

      const resumeOrRunFn = vi.fn().mockImplementation(() => {
        vi.mocked(fakeQueries.nightSpendUsd!).mockResolvedValue(0.6);
        return Promise.reject(new Error("budget exceeded"));
      });

      const scoutFn = vi.fn().mockResolvedValue({ found: 0, queued: 0 });

      const opts = createOpts({
        maxItems: 5,
        hours: 3,
        budgetUsd: 0.5,
        heartbeatMs: 10 * 60 * 1000,
        untilEmpty: true,
      });

      const result = await runNight({
        ...deps,
        scoutFn,
        resumeOrRunFn,
        q: fakeQueries,
      } as NightDeps, opts);

      // Should NOT have recorded budget.reached event
      const budgetReachedEvent = recordedEvents.find(e => e.kind === "budget.reached");
      expect(budgetReachedEvent).toBeUndefined();

      // Should finish immediately with "budget"
      expect(result.stoppedBy).toBe("budget");
    });
  });
});
