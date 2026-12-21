import { describe, it, expect } from "vitest";
import { buildReportData, type ReportRows, type ReportConfig } from "./data.js";
import type { workItems } from "@moonlighter/db";

const cfg: ReportConfig = {
  target: { owner: "demo", repo: "demo" },
};

type WorkItemSelect = typeof workItems.$inferSelect;

function makeItem(overrides: Partial<WorkItemSelect> & { id: number; issueKey: string; rule: string; file: string; line: number; message: string; status: WorkItemSelect["status"] }): WorkItemSelect {
  return {
    nightId: "night-123",
    branch: null,
    effortMin: 10,
    lastFeedback: null,
    prNumber: null,
    parkReason: null,
    attempts: 1,
    updatedAt: new Date("2024-12-22T00:00:00Z"),
    ...overrides,
  };
}

function makeRows(overrides: Partial<ReportRows> = {}): ReportRows {
  return {
    night: {
      id: "night-123",
      startedAt: new Date("2024-12-22T00:00:00Z"),
      endedAt: new Date("2024-12-22T08:00:00Z"),
      status: "finished",
    },
    items: [],
    events: [],
    ...overrides,
  };
}

describe("buildReportData", () => {
  describe("night.started event", () => {
    it("extracts budgetUsd from night.started", () => {
      const rows = makeRows({
        events: [{ kind: "night.started", data: { budgetUsd: 15.5 } }],
      });
      const result = buildReportData(rows, cfg);
      expect(result.budgetUsd).toBe(15.5);
    });

    it("defaults budgetUsd to 0 when not present", () => {
      const rows = makeRows({ events: [] });
      const result = buildReportData(rows, cfg);
      expect(result.budgetUsd).toBe(0);
    });
  });

  describe("night.continued event", () => {
    it("extracts budgetUsd from night.continued", () => {
      const rows = makeRows({
        events: [{ kind: "night.continued", data: { budgetUsd: 20, hours: 5 } }],
      });
      const result = buildReportData(rows, cfg);
      expect(result.budgetUsd).toBe(20);
    });

    it("extracts hours from night.continued", () => {
      const rows = makeRows({
        night: { id: "n1", startedAt: new Date("2024-12-22T00:00:00Z"), endedAt: null, status: "running" },
        events: [{ kind: "night.continued", data: { budgetUsd: 10, hours: 3.5 } }],
      });
      const result = buildReportData(rows, cfg);
      expect(result.hours).toBe(3.5);
    });
  });

  describe("night.finished event", () => {
    it("extracts debtBefore and debtAfter", () => {
      const rows = makeRows({
        events: [{ kind: "night.finished", data: { debtBefore: 675, debtAfter: 600 } }],
      });
      const result = buildReportData(rows, cfg);
      expect(result.debtBefore).toBe(675);
      expect(result.debtAfter).toBe(600);
    });

    it("defaults debt values to 0 when not present", () => {
      const rows = makeRows({ events: [{ kind: "night.finished", data: {} }] });
      const result = buildReportData(rows, cfg);
      expect(result.debtBefore).toBe(0);
      expect(result.debtAfter).toBe(0);
    });
  });

  describe("tirion.finished event", () => {
    it("counts tirion runs and accumulates cost", () => {
      const rows = makeRows({
        events: [
          { kind: "tirion.finished", data: { costUsd: 0.05 } },
          { kind: "tirion.finished", data: { costUsd: 0.03 } },
        ],
      });
      const result = buildReportData(rows, cfg);
      expect(result.tirionRuns).toBe(2);
      expect(result.costUsd).toBeCloseTo(0.08);
    });
  });

  describe("omega.spend event", () => {
    it("accumulates cost from omega.spend", () => {
      const rows = makeRows({
        events: [
          { kind: "tirion.finished", data: { costUsd: 0.02 } },
          { kind: "omega.spend", data: { costUsd: 0.01 } },
        ],
      });
      const result = buildReportData(rows, cfg);
      expect(result.costUsd).toBeCloseTo(0.03);
    });
  });

  describe("incident.post_merge_failed event", () => {
    it("extracts incidents with all fields", () => {
      const rows = makeRows({
        events: [
          { kind: "incident.post_merge_failed", data: { issueKey: "ISSUE-1", prNumber: 123, revertPr: 124 } },
        ],
      });
      const result = buildReportData(rows, cfg);
      expect(result.incidents).toEqual([
        { issueKey: "ISSUE-1", prNumber: 123, revertPr: 124 },
      ]);
    });

    it("sets revertPr to null when not present", () => {
      const rows = makeRows({
        events: [
          { kind: "incident.post_merge_failed", data: { issueKey: "ISSUE-2", prNumber: 200 } },
        ],
      });
      const result = buildReportData(rows, cfg);
      expect(result.incidents).toEqual([
        { issueKey: "ISSUE-2", prNumber: 200, revertPr: null },
      ]);
    });

    it("skips incident without issueKey or prNumber", () => {
      const rows = makeRows({
        events: [
          { kind: "incident.post_merge_failed", data: { issueKey: "ISSUE-3" } },
          { kind: "incident.post_merge_failed", data: { prNumber: 300 } },
        ],
      });
      const result = buildReportData(rows, cfg);
      expect(result.incidents).toEqual([]);
    });
  });

  describe("heartbeat event", () => {
    it("counts heartbeats", () => {
      const rows = makeRows({
        events: [
          { kind: "heartbeat", data: {} },
          { kind: "heartbeat", data: {} },
          { kind: "heartbeat", data: {} },
        ],
      });
      const result = buildReportData(rows, cfg);
      expect(result.heartbeats).toBe(3);
    });
  });

  describe("hours calculation", () => {
    it("calculates hours from start/end when endedAt is present", () => {
      const rows = makeRows({
        night: {
          id: "night-1",
          startedAt: new Date("2024-12-22T00:00:00Z"),
          endedAt: new Date("2024-12-22T06:30:00Z"),
          status: "finished",
        },
      });
      const result = buildReportData(rows, cfg);
      expect(result.hours).toBe(6.5);
    });

    it("uses night.continued hours when endedAt is null", () => {
      const rows = makeRows({
        night: {
          id: "night-2",
          startedAt: new Date("2024-12-22T00:00:00Z"),
          endedAt: null,
          status: "running",
        },
        events: [{ kind: "night.continued", data: { hours: 4.2 } }],
      });
      const result = buildReportData(rows, cfg);
      expect(result.hours).toBe(4.2);
    });

    it("uses heartbeat count approx (5 min per heartbeat) when no endedAt or continued", () => {
      const rows = makeRows({
        night: {
          id: "night-3",
          startedAt: new Date("2024-12-22T00:00:00Z"),
          endedAt: null,
          status: "running",
        },
        events: Array(12).fill({ kind: "heartbeat", data: {} }),
      });
      const result = buildReportData(rows, cfg);
      // 12 heartbeats * 5 min = 60 min = 1 hour
      expect(result.hours).toBe(1);
    });

    it("prefers endedAt over heartbeat count", () => {
      const rows = makeRows({
        night: {
          id: "night-4",
          startedAt: new Date("2024-12-22T00:00:00Z"),
          endedAt: new Date("2024-12-22T02:00:00Z"),
          status: "finished",
        },
        events: Array(100).fill({ kind: "heartbeat", data: {} }),
      });
      const result = buildReportData(rows, cfg);
      expect(result.hours).toBe(2);
    });

    it("prefers endedAt over night.continued", () => {
      const rows = makeRows({
        night: {
          id: "night-5",
          startedAt: new Date("2024-12-22T00:00:00Z"),
          endedAt: new Date("2024-12-22T03:00:00Z"),
          status: "finished",
        },
        events: [{ kind: "night.continued", data: { hours: 10 } }],
      });
      const result = buildReportData(rows, cfg);
      expect(result.hours).toBe(3);
    });
  });

  describe("item mapping by outcome events", () => {
    it("maps merged items with PR URL when item.merged event exists", () => {
      const rows = makeRows({
        items: [
          makeItem({
            id: 1,
            issueKey: "ISSUE-1",
            rule: "python:S4790",
            file: "src/hash.py",
            line: 10,
            message: "Use secure hash",
            status: "merged",
            prNumber: 42,
            attempts: 2,
          }),
        ],
        events: [
          { kind: "item.merged", data: { issueKey: "ISSUE-1", prNumber: 42 }, workItemId: 1 },
        ],
      });
      const result = buildReportData(rows, cfg);
      expect(result.merged).toHaveLength(1);
      expect(result.merged[0]).toEqual({
        issueKey: "ISSUE-1",
        rule: "python:S4790",
        file: "src/hash.py",
        line: 10,
        message: "Use secure hash",
        prNumber: 42,
        prUrl: "https://github.com/demo/demo/pull/42",
        reason: null,
        attempts: 2,
      });
    });

    it("maps parked items with reason from event", () => {
      const rows = makeRows({
        items: [
          makeItem({
            id: 2,
            issueKey: "ISSUE-2",
            rule: "javascript:S1442",
            file: "app.js",
            line: 5,
            message: "Fix this",
            status: "parked",
            prNumber: null,
            parkReason: "Too complex for auto-fix",
            attempts: 1,
          }),
        ],
        events: [
          { kind: "item.parked", data: { issueKey: "ISSUE-2", reason: "Event reason" }, workItemId: 2 },
        ],
      });
      const result = buildReportData(rows, cfg);
      expect(result.parked).toHaveLength(1);
      expect(result.parked[0].reason).toBe("Event reason");
      expect(result.parked[0].prNumber).toBeNull();
      expect(result.parked[0].prUrl).toBeNull();
    });

    it("falls back to work_items.parkReason when event has no reason", () => {
      const rows = makeRows({
        items: [
          makeItem({
            id: 2,
            issueKey: "ISSUE-2",
            rule: "javascript:S1442",
            file: "app.js",
            line: 5,
            message: "Fix this",
            status: "parked",
            prNumber: null,
            parkReason: "Fallback reason",
            attempts: 1,
          }),
        ],
        events: [
          { kind: "item.parked", data: { issueKey: "ISSUE-2" }, workItemId: 2 },
        ],
      });
      const result = buildReportData(rows, cfg);
      expect(result.parked).toHaveLength(1);
      expect(result.parked[0].reason).toBe("Fallback reason");
    });

    it("maps failed items with reason from event", () => {
      const rows = makeRows({
        items: [
          makeItem({
            id: 3,
            issueKey: "ISSUE-3",
            rule: "typescript:S1234",
            file: "ts/iface.ts",
            line: 100,
            message: "Type error",
            status: "failed",
            prNumber: 50,
            parkReason: "Tests failed",
            attempts: 3,
          }),
        ],
        events: [
          { kind: "item.failed", data: { issueKey: "ISSUE-3", reason: "Event failure reason" }, workItemId: 3 },
        ],
      });
      const result = buildReportData(rows, cfg);
      expect(result.failed).toHaveLength(1);
      expect(result.failed[0].rule).toBe("typescript:S1234");
      expect(result.failed[0].reason).toBe("Event failure reason");
    });

    it("classifies items by LAST outcome event within the night", () => {
      // An item merged on a later night but parked tonight shows as parked
      const rows = makeRows({
        items: [
          makeItem({ id: 1, issueKey: "I1", rule: "r1", file: "f1", line: 1, message: "m1", status: "merged", prNumber: 100 }),
        ],
        events: [
          { kind: "item.parked", data: { issueKey: "I1", reason: "Parked tonight" }, workItemId: 1 },
          // Note: no item.merged event this night - it merged on a later night
        ],
      });
      const result = buildReportData(rows, cfg);
      expect(result.parked).toHaveLength(1);
      expect(result.merged).toHaveLength(0);
      expect(result.parked[0].reason).toBe("Parked tonight");
    });

    it("item requeued then merged tonight is listed as merged", () => {
      const rows = makeRows({
        items: [
          makeItem({ id: 2, issueKey: "I2", rule: "r2", file: "f2", line: 2, message: "m2", status: "merged", prNumber: 200 }),
        ],
        events: [
          { kind: "item.requeued", data: { issueKey: "I2", feedback: "Try again" }, workItemId: 2 },
          { kind: "item.merged", data: { issueKey: "I2", prNumber: 200 }, workItemId: 2 },
        ],
      });
      const result = buildReportData(rows, cfg);
      expect(result.merged).toHaveLength(1);
      expect(result.parked).toHaveLength(0);
      expect(result.failed).toHaveLength(0);
    });

    it("items without outcome events this night are not listed", () => {
      const rows = makeRows({
        items: [
          makeItem({ id: 1, issueKey: "I1", rule: "r1", file: "f1", line: 1, message: "m1", status: "queued" }),
          makeItem({ id: 2, issueKey: "I2", rule: "r2", file: "f2", line: 2, message: "m2", status: "failed" }),
        ],
        events: [
          // No outcome events for these items
        ],
      });
      const result = buildReportData(rows, cfg);
      expect(result.merged).toHaveLength(0);
      expect(result.parked).toHaveLength(0);
      expect(result.failed).toHaveLength(0);
    });

    it("uses last outcome when multiple outcome events exist for same item", () => {
      const rows = makeRows({
        items: [
          makeItem({ id: 1, issueKey: "I1", rule: "r1", file: "f1", line: 1, message: "m1", status: "failed" }),
        ],
        events: [
          { kind: "item.merged", data: { issueKey: "I1", prNumber: 300 }, workItemId: 1 },
          { kind: "item.failed", data: { issueKey: "I1", reason: "Revert PR merged" }, workItemId: 1 },
        ],
      });
      const result = buildReportData(rows, cfg);
      // Last event is item.failed
      expect(result.failed).toHaveLength(1);
      expect(result.merged).toHaveLength(0);
      expect(result.failed[0].reason).toBe("Revert PR merged");
    });
    
    it("splits awaiting approval items into separate list", () => {
      const rows = makeRows({
        items: [
          makeItem({
            id: 1,
            issueKey: "ISSUE-1",
            rule: "python:S4790",
            file: "src/hash.py",
            line: 10,
            message: "Use secure hash",
            status: "parked",
            prNumber: 42,
            parkReason: "awaiting approval: quality gate passed, PR #42",
            attempts: 1,
          }),
          makeItem({
            id: 2,
            issueKey: "ISSUE-2",
            rule: "python:S1763",
            file: "src/util.py",
            line: 20,
            message: "Fix this",
            status: "parked",
            prNumber: 43,
            parkReason: "Too complex for auto-fix",
            attempts: 1,
          }),
        ],
        events: [
          { kind: "item.parked", data: { issueKey: "ISSUE-1", reason: "awaiting approval: quality gate passed, PR #42", prNumber: 42 }, workItemId: 1 },
          { kind: "item.parked", data: { issueKey: "ISSUE-2", reason: "Too complex for auto-fix" }, workItemId: 2 },
        ],
      });
      const result = buildReportData(rows, cfg);
      expect(result.awaitingApproval).toHaveLength(1);
      expect(result.awaitingApproval[0].issueKey).toBe("ISSUE-1");
      expect(result.awaitingApproval[0].prNumber).toBe(42);
      expect(result.parked).toHaveLength(1);
      expect(result.parked[0].issueKey).toBe("ISSUE-2");
    });
  });

  describe("error handling", () => {
    it("throws when night is null", () => {
      const rows = makeRows({ night: null });
      expect(() => buildReportData(rows, cfg)).toThrow("Night not found");
    });
  });

  describe("return shape", () => {
    it("returns all expected fields", () => {
      const rows = makeRows({
        events: [
          { kind: "night.started", data: { budgetUsd: 10 } },
          { kind: "night.finished", data: { debtBefore: 100, debtAfter: 80 } },
        ],
      });
      const result = buildReportData(rows, cfg);
      
      expect(result.nightId).toBe("night-123");
      expect(result.startedAt).toBeInstanceOf(Date);
      expect(result.endedAt).toBeInstanceOf(Date);
      expect(result.status).toBe("finished");
      expect(result.debtBefore).toBe(100);
      expect(result.debtAfter).toBe(80);
      expect(result.merged).toEqual([]);
      expect(result.parked).toEqual([]);
      expect(result.awaitingApproval).toEqual([]);
      expect(result.failed).toEqual([]);
      expect(result.incidents).toEqual([]);
      expect(result.costUsd).toBe(0);
      expect(result.budgetUsd).toBe(10);
      expect(result.tirionRuns).toBe(0);
      expect(result.heartbeats).toBe(0);
      expect(result.hours).toBe(8);
    });
  });
});
