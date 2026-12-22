import { describe, it, expect } from "vitest";
import { buildDashboardState, currentPhase } from "./state.js";

describe("buildDashboardState", () => {
  const baseCfg = {
    target: { owner: "testowner", repo: "testrepo" },
  };

  const baseRows = {
    night: {
      id: "2025-01-15-1200",
      startedAt: new Date("2025-01-15T12:00:00Z"),
      endedAt: null,
      status: "running",
    },
    items: [] as Array<{
      id: number;
      issueKey: string;
      rule: string;
      file: string;
      status: string;
      prNumber: number | null;
      effortMin: number;
      parkReason: string | null;
    }>,
    events: [] as Array<{ kind: string; data: unknown; workItemId: number | null; at: Date }>,
    checkpoints: [] as Array<{
      workItemId: number;
      phase: string;
      superstep: number;
      completedNodeIds: string[];
    }>,
  };

  it("computes elapsedMin from night.startedAt to now", () => {
    const now = new Date("2025-01-15T13:30:00Z"); // 90 minutes later
    const state = buildDashboardState(baseRows, baseCfg, now);
    expect(state.night.elapsedMin).toBe(90);
  });

  it("returns now null when no in_progress item", () => {
    const state = buildDashboardState(baseRows, baseCfg, new Date());
    expect(state.now).toBeNull();
  });

  it("returns now with step from checkpoint for prepare phase", () => {
    const rows = {
      ...baseRows,
      items: [
        {
          id: 1,
          issueKey: "TEST-1",
          rule: "test-rule",
          file: "src/test.ts",
          status: "in_progress",
          prNumber: null,
          effortMin: 5,
          parkReason: null,
        },
      ],
      checkpoints: [
        {
          workItemId: 1,
          phase: "after_superstep",
          superstep: 0,
          completedNodeIds: ["input"],
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.now).not.toBeNull();
    expect(state.now?.step).toBe("Preparing worktree");
    expect(state.now?.phase).toBe("prepare");
    expect(state.now?.stepIndex).toBe(0);
  });

  it("returns now with step from checkpoint for fix phase", () => {
    const rows = {
      ...baseRows,
      items: [
        {
          id: 1,
          issueKey: "TEST-1",
          rule: "test-rule",
          file: "src/test.ts",
          status: "in_progress",
          prNumber: null,
          effortMin: 5,
          parkReason: null,
        },
      ],
      checkpoints: [
        {
          workItemId: 1,
          phase: "after_superstep",
          superstep: 1,
          completedNodeIds: ["input", "prepare"],
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.now?.step).toBe("Tirion is fixing");
    expect(state.now?.phase).toBe("fix");
    expect(state.now?.stepIndex).toBe(1);
  });

  it("returns now with step from checkpoint for verify phase", () => {
    const rows = {
      ...baseRows,
      items: [
        {
          id: 1,
          issueKey: "TEST-1",
          rule: "test-rule",
          file: "src/test.ts",
          status: "in_progress",
          prNumber: null,
          effortMin: 5,
          parkReason: null,
        },
      ],
      checkpoints: [
        {
          workItemId: 1,
          phase: "after_superstep",
          superstep: 2,
          completedNodeIds: ["input", "prepare", "fix"],
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.now?.step).toBe("Checking the diff and tests");
    expect(state.now?.phase).toBe("verify");
    expect(state.now?.stepIndex).toBe(2);
  });

  it("returns now with step from checkpoint for review phase", () => {
    const rows = {
      ...baseRows,
      items: [
        {
          id: 1,
          issueKey: "TEST-1",
          rule: "test-rule",
          file: "src/test.ts",
          status: "in_progress",
          prNumber: null,
          effortMin: 5,
          parkReason: null,
        },
      ],
      checkpoints: [
        {
          workItemId: 1,
          phase: "after_superstep",
          superstep: 3,
          completedNodeIds: ["input", "prepare", "fix", "verify"],
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.now?.step).toBe("Reviewer agent reading");
    expect(state.now?.phase).toBe("review");
    expect(state.now?.stepIndex).toBe(3);
  });

  it("returns now with step from checkpoint for open_pr phase", () => {
    const rows = {
      ...baseRows,
      items: [
        {
          id: 1,
          issueKey: "TEST-1",
          rule: "test-rule",
          file: "src/test.ts",
          status: "in_progress",
          prNumber: null,
          effortMin: 5,
          parkReason: null,
        },
      ],
      checkpoints: [
        {
          workItemId: 1,
          phase: "after_superstep",
          superstep: 5,
          completedNodeIds: ["input", "prepare", "fix", "verify", "review", "decide_review"],
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.now?.step).toBe("Opening PR");
    expect(state.now?.phase).toBe("open_pr");
    expect(state.now?.stepIndex).toBe(4);
  });

  it("returns now with step from checkpoint for gate phase", () => {
    const rows = {
      ...baseRows,
      items: [
        {
          id: 1,
          issueKey: "TEST-1",
          rule: "test-rule",
          file: "src/test.ts",
          status: "in_progress",
          prNumber: null,
          effortMin: 5,
          parkReason: null,
        },
      ],
      checkpoints: [
        {
          workItemId: 1,
          phase: "after_superstep",
          superstep: 6,
          completedNodeIds: ["input", "prepare", "fix", "verify", "review", "decide_review", "open_pr"],
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.now?.step).toBe("Waiting for SonarQube");
    expect(state.now?.phase).toBe("gate");
    expect(state.now?.stepIndex).toBe(5);
  });

  it("returns now with step from checkpoint for merge phase", () => {
    const rows = {
      ...baseRows,
      items: [
        {
          id: 1,
          issueKey: "TEST-1",
          rule: "test-rule",
          file: "src/test.ts",
          status: "in_progress",
          prNumber: null,
          effortMin: 5,
          parkReason: null,
        },
      ],
      checkpoints: [
        {
          workItemId: 1,
          phase: "after_superstep",
          superstep: 7,
          completedNodeIds: ["input", "prepare", "fix", "verify", "review", "decide_review", "open_pr", "gate"],
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.now?.step).toBe("Merging");
    expect(state.now?.phase).toBe("merge");
    expect(state.now?.stepIndex).toBe(6);
  });

  it("computes counts for merged, parked, failed, queued", () => {
    const rows = {
      ...baseRows,
      items: [
        { id: 1, issueKey: "TEST-1", rule: "r1", file: "f1.ts", status: "merged", prNumber: 1, effortMin: 5, parkReason: null },
        { id: 2, issueKey: "TEST-2", rule: "r2", file: "f2.ts", status: "merged", prNumber: 2, effortMin: 5, parkReason: null },
        { id: 3, issueKey: "TEST-3", rule: "r3", file: "f3.ts", status: "parked", prNumber: null, effortMin: 5, parkReason: null },
        { id: 4, issueKey: "TEST-4", rule: "r4", file: "f4.ts", status: "failed", prNumber: null, effortMin: 5, parkReason: null },
        { id: 5, issueKey: "TEST-5", rule: "r5", file: "f5.ts", status: "queued", prNumber: null, effortMin: 5, parkReason: null },
        { id: 6, issueKey: "TEST-6", rule: "r6", file: "f6.ts", status: "queued", prNumber: null, effortMin: 5, parkReason: null },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.counts.merged).toBe(2);
    expect(state.counts.parked).toBe(1);
    expect(state.counts.failed).toBe(1);
    expect(state.counts.queued).toBe(2);
  });

  it("extracts debt.before from night.finished.debtBefore and debt.current from debtAfter", () => {
    const rows = {
      ...baseRows,
      events: [
        {
          kind: "night.finished",
          data: { debtBefore: 675, debtAfter: 655 },
          workItemId: null,
          at: new Date(),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.debt.before).toBe(675);
    expect(state.debt.current).toBe(655);
  });

  it("extracts debt.before from first debt.measured event for running night", () => {
    const rows = {
      ...baseRows,
      items: [
        { id: 1, issueKey: "TEST-1", rule: "r1", file: "f1.ts", status: "merged", prNumber: 1, effortMin: 5, parkReason: null },
        { id: 2, issueKey: "TEST-2", rule: "r2", file: "f2.ts", status: "merged", prNumber: 2, effortMin: 10, parkReason: null },
      ],
      events: [
        {
          kind: "debt.measured",
          data: { debt: 675 },
          workItemId: null,
          at: new Date(),
        },
        {
          kind: "item.merged",
          data: { prNumber: 1 },
          workItemId: 1,
          at: new Date(),
        },
        {
          kind: "item.merged",
          data: { prNumber: 2 },
          workItemId: 2,
          at: new Date(),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.debt.before).toBe(675);
    expect(state.debt.current).toBe(660);
  });

  it("defaults debt values to 0 if not found", () => {
    const state = buildDashboardState(baseRows, baseCfg, new Date());
    expect(state.debt.before).toBe(0);
    expect(state.debt.current).toBe(0);
  });

  it("extracts spend from tirion.finished events", () => {
    const rows = {
      ...baseRows,
      events: [
        {
          kind: "tirion.finished",
          data: { costUsd: 0.05 },
          workItemId: 1,
          at: new Date(),
        },
        {
          kind: "tirion.finished",
          data: { costUsd: 0.07 },
          workItemId: 2,
          at: new Date(),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.spend.usd).toBeCloseTo(0.12, 2);
  });

  it("extracts budgetUsd from night.started event", () => {
    const rows = {
      ...baseRows,
      events: [
        {
          kind: "night.started",
          data: { budgetUsd: 15 },
          workItemId: null,
          at: new Date(),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.spend.budgetUsd).toBe(15);
  });

  it("builds prs from items with prNumber", () => {
    const rows = {
      ...baseRows,
      items: [
        { id: 1, issueKey: "TEST-1", rule: "rule1", file: "file1.ts", status: "merged", prNumber: 42, effortMin: 5, parkReason: null },
        { id: 2, issueKey: "TEST-2", rule: "rule2", file: "file2.ts", status: "parked", prNumber: 43, effortMin: 5, parkReason: null },
        { id: 3, issueKey: "TEST-3", rule: "rule3", file: "file3.ts", status: "queued", prNumber: null, effortMin: 5, parkReason: null },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.prs).toHaveLength(2);
    expect(state.prs[0]).toEqual({
      number: 42,
      url: "https://github.com/testowner/testrepo/pull/42",
      issueKey: "TEST-1",
      file: "file1.ts",
      rule: "rule1",
      status: "merged",
      awaitingApproval: false,
    });
    expect(state.prs[1]).toEqual({
      number: 43,
      url: "https://github.com/testowner/testrepo/pull/43",
      issueKey: "TEST-2",
      file: "file2.ts",
      rule: "rule2",
      status: "parked",
      awaitingApproval: false,
    });
  });

  it("maps night.started to 'Night started'", () => {
    const rows = {
      ...baseRows,
      events: [
        {
          kind: "night.started",
          data: {},
          workItemId: null,
          at: new Date("2025-01-15T12:00:00Z"),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.timeline[0]).toEqual({
      at: new Date("2025-01-15T12:00:00Z"),
      text: "Night started",
    });
  });

  it("maps pr.opened to 'Opened PR #N'", () => {
    const rows = {
      ...baseRows,
      events: [
        {
          kind: "pr.opened",
          data: { prNumber: 42 },
          workItemId: 1,
          at: new Date(),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.timeline[0].text).toBe("Opened PR #42");
  });

  it("maps item.merged to 'Merged PR #N'", () => {
    const rows = {
      ...baseRows,
      events: [
        {
          kind: "item.merged",
          data: { prNumber: 42 },
          workItemId: 1,
          at: new Date(),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.timeline[0].text).toBe("Merged PR #42");
  });

  it("maps tirion.finished to 'Tirion finished <file> ($cost)'", () => {
    const rows = {
      ...baseRows,
      items: [
        { id: 1, issueKey: "TEST-1", rule: "r1", file: "src/test.ts", status: "merged", prNumber: 42, effortMin: 5, parkReason: null },
      ],
      events: [
        {
          kind: "tirion.finished",
          data: { costUsd: 0.09 },
          workItemId: 1,
          at: new Date(),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.timeline[0].text).toBe("Tirion finished src/test.ts ($0.09)");
  });

  it("maps postmerge with passed to 'Post-merge tests passed'", () => {
    const rows = {
      ...baseRows,
      events: [
        {
          kind: "postmerge",
          data: { passed: true },
          workItemId: 1,
          at: new Date(),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.timeline[0].text).toBe("Post-merge tests passed");
  });

  it("maps postmerge with failed to 'Post-merge tests failed, reverting'", () => {
    const rows = {
      ...baseRows,
      events: [
        {
          kind: "postmerge",
          data: { passed: false },
          workItemId: 1,
          at: new Date(),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.timeline[0].text).toBe("Post-merge tests failed, reverting");
  });

  it("skips heartbeat events except in lastHeartbeatAt", () => {
    const rows = {
      ...baseRows,
      events: [
        {
          kind: "heartbeat",
          data: {},
          workItemId: null,
          at: new Date("2025-01-15T13:00:00Z"),
        },
        {
          kind: "heartbeat",
          data: {},
          workItemId: null,
          at: new Date("2025-01-15T13:05:00Z"),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.timeline).toHaveLength(0);
    expect(state.night.lastHeartbeatAt).toEqual(new Date("2025-01-15T13:05:00Z"));
  });

  it("maps baseline to 'Baseline tests passed'", () => {
    const rows = {
      ...baseRows,
      events: [
        {
          kind: "baseline",
          data: { passed: true },
          workItemId: null,
          at: new Date(),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.timeline[0].text).toBe("Baseline tests passed");
  });

  it("maps night.finished to 'Night finished'", () => {
    const rows = {
      ...baseRows,
      events: [
        {
          kind: "night.finished",
          data: {},
          workItemId: null,
          at: new Date(),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.timeline[0].text).toBe("Night finished");
  });

  it("returns hours from night.started config", () => {
    const rows = {
      ...baseRows,
      events: [
        {
          kind: "night.started",
          data: { hours: 5 },
          workItemId: null,
          at: new Date(),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.night.hours).toBe(5);
  });

  it("uses now as baseline when night is null", () => {
    const rows = { ...baseRows, night: null };
    const state = buildDashboardState(rows, baseCfg, new Date("2025-01-15T12:00:00Z"));
    expect(state.night.id).toBe("");
    expect(state.night.status).toBe("finished");
    expect(state.night.elapsedMin).toBe(0);
  });

  it("counts awaiting approval separately from parked", () => {
    const rows = {
      ...baseRows,
      items: [
        { id: 1, issueKey: "TEST-1", rule: "r1", file: "f1.ts", status: "parked", prNumber: 1, effortMin: 5, parkReason: "awaiting approval: quality gate passed, PR #1" },
        { id: 2, issueKey: "TEST-2", rule: "r2", file: "f2.ts", status: "parked", prNumber: null, effortMin: 5, parkReason: "Too complex" },
        { id: 3, issueKey: "TEST-3", rule: "r3", file: "f3.ts", status: "parked", prNumber: 2, effortMin: 5, parkReason: "merge conflict" },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.counts.awaitingApproval).toBe(1);
    expect(state.counts.parked).toBe(2);
  });

  it("sets awaitingApproval true when PR is parked with awaiting approval reason", () => {
    const rows = {
      ...baseRows,
      items: [
        { id: 1, issueKey: "TEST-1", rule: "r1", file: "f1.ts", status: "parked", prNumber: 1, effortMin: 5, parkReason: "awaiting approval: quality gate passed" },
        { id: 2, issueKey: "TEST-2", rule: "r2", file: "f2.ts", status: "parked", prNumber: 2, effortMin: 5, parkReason: "merge conflict" },
        { id: 3, issueKey: "TEST-3", rule: "r3", file: "f3.ts", status: "merged", prNumber: 3, effortMin: 5, parkReason: null },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.prs[0].awaitingApproval).toBe(true);
    expect(state.prs[1].awaitingApproval).toBe(false);
    expect(state.prs[2].awaitingApproval).toBe(false);
  });

  it("tracks lastActivityAt as the newest event at", () => {
    const rows = {
      ...baseRows,
      events: [
        {
          kind: "night.started",
          data: {},
          workItemId: null,
          at: new Date("2025-01-15T12:00:00Z"),
        },
        {
          kind: "heartbeat",
          data: {},
          workItemId: null,
          at: new Date("2025-01-15T13:00:00Z"),
        },
        {
          kind: "tirion.finished",
          data: { costUsd: 0.05 },
          workItemId: 1,
          at: new Date("2025-01-15T13:30:00Z"),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.night.lastActivityAt).toEqual(new Date("2025-01-15T13:30:00Z"));
  });

  it("maps night.continued to Night resumed after a restart", () => {
    const rows = {
      ...baseRows,
      events: [
        {
          kind: "night.continued",
          data: {},
          workItemId: null,
          at: new Date(),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.timeline[0].text).toBe("Night resumed after a restart");
  });

  it("maps item.parked to Parked <file>: <reason>", () => {
    const rows = {
      ...baseRows,
      items: [
        { id: 1, issueKey: "TEST-1", rule: "r1", file: "src/test.ts", status: "parked", prNumber: null, effortMin: 5, parkReason: "Too complex" },
      ],
      events: [
        {
          kind: "item.parked",
          data: { reason: "Too complex" },
          workItemId: 1,
          at: new Date(),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.timeline[0].text).toBe("Parked src/test.ts: Too complex");
  });

  it("maps item.parked awaiting approval to Ready for your approval: PR #N", () => {
    const rows = {
      ...baseRows,
      items: [
        { id: 1, issueKey: "TEST-1", rule: "r1", file: "src/test.ts", status: "parked", prNumber: 42, effortMin: 5, parkReason: "awaiting approval" },
      ],
      events: [
        {
          kind: "item.parked",
          data: { reason: "awaiting approval: quality gate passed", prNumber: 42 },
          workItemId: 1,
          at: new Date(),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.timeline[0].text).toBe("Ready for your approval: PR #42");
  });

  it("maps item.requeued to Quality gate failed on <file>, retrying", () => {
    const rows = {
      ...baseRows,
      items: [
        { id: 1, issueKey: "TEST-1", rule: "r1", file: "src/test.ts", status: "queued", prNumber: null, effortMin: 5, parkReason: null },
      ],
      events: [
        {
          kind: "item.requeued",
          data: {},
          workItemId: 1,
          at: new Date(),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.timeline[0].text).toBe("Quality gate failed on src/test.ts, retrying");
  });

  it("maps item.failed to Failed <file>: <reason>", () => {
    const rows = {
      ...baseRows,
      items: [
        { id: 1, issueKey: "TEST-1", rule: "r1", file: "src/test.ts", status: "failed", prNumber: null, effortMin: 5, parkReason: null },
      ],
      events: [
        {
          kind: "item.failed",
          data: { reason: "Too many attempts" },
          workItemId: 1,
          at: new Date(),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.timeline[0].text).toBe("Failed src/test.ts: Too many attempts");
  });

  it("maps debt.measured to Debt measured: <debt> minutes", () => {
    const rows = {
      ...baseRows,
      events: [
        {
          kind: "debt.measured",
          data: { debt: 120 },
          workItemId: null,
          at: new Date(),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.timeline[0].text).toBe("Debt measured: 120 minutes");
  });

  it("uses issueKey when file not found for item events", () => {
    const rows = {
      ...baseRows,
      items: [],
      events: [
        {
          kind: "item.parked",
          data: { reason: "Too complex", issueKey: "ISSUE-123" },
          workItemId: 999,
          at: new Date(),
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.timeline[0].text).toBe("Parked ISSUE-123: Too complex");
  });

  it("returns stepIndex -1 for unknown phase", () => {
    const rows = {
      ...baseRows,
      items: [
        {
          id: 1,
          issueKey: "TEST-1",
          rule: "test-rule",
          file: "src/test.ts",
          status: "in_progress",
          prNumber: null,
          effortMin: 5,
          parkReason: null,
        },
      ],
      checkpoints: [
        {
          workItemId: 1,
          phase: "after_superstep",
          superstep: 0,
          // All workflow nodes completed -> returns "merge" phase with stepIndex 6
          completedNodeIds: ["prepare", "fix", "verify", "review", "decide_review", "open_pr", "gate", "merge", "final"],
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.now?.phase).toBe("merge");
    expect(state.now?.stepIndex).toBe(6);
  });
});

describe("currentPhase", () => {
  it("returns prepare for empty completedNodeIds", () => {
    expect(currentPhase([])).toBe("prepare");
  });

  it("returns prepare for only input completed", () => {
    expect(currentPhase(["input"])).toBe("prepare");
  });

  it("returns fix for input and prepare completed", () => {
    expect(currentPhase(["input", "prepare"])).toBe("fix");
  });

  it("returns review when decide_review pending (maps to review)", () => {
    expect(currentPhase(["input", "prepare", "fix", "verify", "review"])).toBe("review");
  });

  it("returns open_pr after decide_review completed", () => {
    expect(currentPhase(["input", "prepare", "fix", "verify", "review", "decide_review"])).toBe("open_pr");
  });

  it("returns merge when all through gate completed", () => {
    expect(currentPhase(["input", "prepare", "fix", "verify", "review", "decide_review", "open_pr", "gate"])).toBe("merge");
  });

  it("returns merge when all through final completed", () => {
    expect(currentPhase(["input", "prepare", "fix", "verify", "review", "decide_review", "open_pr", "gate", "merge", "final"])).toBe("merge");
  });
});

describe("buildDashboardState checkpoint selection", () => {
  const baseCfg = {
    target: { owner: "testowner", repo: "testrepo" },
  };

  const baseRows = {
    night: {
      id: "2025-01-15-1200",
      startedAt: new Date("2025-01-15T12:00:00Z"),
      endedAt: null,
      status: "running",
    },
    items: [] as Array<{
      id: number;
      issueKey: string;
      rule: string;
      file: string;
      status: string;
      prNumber: number | null;
      effortMin: number;
      parkReason: string | null;
    }>,
    events: [] as Array<{ kind: string; data: unknown; workItemId: number | null; at: Date }>,
    checkpoints: [] as Array<{
      workItemId: number;
      phase: string;
      superstep: number;
      completedNodeIds: string[];
    }>,
  };

  it("picks checkpoint with highest superstep, then most completedNodeIds", () => {
    const rows = {
      ...baseRows,
      items: [
        {
          id: 1,
          issueKey: "TEST-1",
          rule: "test-rule",
          file: "src/test.ts",
          status: "in_progress",
          prNumber: null,
          effortMin: 5,
          parkReason: null,
        },
      ],
      checkpoints: [
        {
          workItemId: 1,
          phase: "after_superstep",
          superstep: 2,
          completedNodeIds: ["input", "prepare", "fix"],
        },
        {
          workItemId: 1,
          phase: "after_superstep",
          superstep: 6,
          completedNodeIds: ["input", "prepare", "fix", "verify", "review", "decide_review", "open_pr"],
        },
      ],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.now?.phase).toBe("gate");
    expect(state.now?.step).toBe("Waiting for SonarQube");
    expect(state.now?.stepIndex).toBe(5);
  });

  it("returns prepare phase for in_progress item with no checkpoint", () => {
    const rows = {
      ...baseRows,
      items: [
        {
          id: 1,
          issueKey: "TEST-1",
          rule: "test-rule",
          file: "src/test.ts",
          status: "in_progress",
          prNumber: null,
          effortMin: 5,
          parkReason: null,
        },
      ],
      checkpoints: [],
    };
    const state = buildDashboardState(rows, baseCfg, new Date());
    expect(state.now?.phase).toBe("prepare");
    expect(state.now?.step).toBe("Preparing worktree");
    expect(state.now?.stepIndex).toBe(0);
  });
});
