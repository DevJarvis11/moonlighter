import { describe, it, expect } from "vitest";
import { buildHistory } from "./history.js";

describe("buildHistory", () => {
  const baseCfg = {
    target: { owner: "testowner", repo: "testrepo" },
  };

  it("builds totals from items", () => {
    const rows = {
      nights: [
        { id: "2025-01-15-1200", startedAt: new Date("2025-01-15T12:00:00Z"), endedAt: new Date("2025-01-15T18:00:00Z"), status: "finished" },
      ],
      summaries: [
        { nightId: "2025-01-15-1200", data: { merged: 2, parked: 1, failed: 1 } },
      ],
      items: [
        { issueKey: "TEST-1", rule: "r1", file: "f1.ts", status: "merged", prNumber: 1, parkReason: null, effortMin: 5, nightId: "2025-01-15-1200", updatedAt: new Date() },
        { issueKey: "TEST-2", rule: "r2", file: "f2.ts", status: "merged", prNumber: 2, parkReason: null, effortMin: 5, nightId: "2025-01-15-1200", updatedAt: new Date() },
        { issueKey: "TEST-3", rule: "r3", file: "f3.ts", status: "parked", prNumber: null, parkReason: "Too complex", effortMin: 5, nightId: "2025-01-15-1200", updatedAt: new Date() },
        { issueKey: "TEST-4", rule: "r4", file: "f4.ts", status: "failed", prNumber: null, parkReason: null, effortMin: 5, nightId: "2025-01-15-1200", updatedAt: new Date() },
      ],
    };
    const history = buildHistory(rows, baseCfg);
    expect(history.totals.nights).toBe(1);
    expect(history.totals.merged).toBe(2);
    expect(history.totals.parked).toBe(1);
    expect(history.totals.awaitingApproval).toBe(0);
  });

  it("counts awaitingApproval separately from parked", () => {
    const rows = {
      nights: [
        { id: "2025-01-15-1200", startedAt: new Date("2025-01-15T12:00:00Z"), endedAt: new Date("2025-01-15T18:00:00Z"), status: "finished" },
      ],
      summaries: [],
      items: [
        { issueKey: "TEST-1", rule: "r1", file: "f1.ts", status: "parked", prNumber: 1, parkReason: "awaiting approval: quality gate passed, PR #1", effortMin: 5, nightId: "2025-01-15-1200", updatedAt: new Date() },
        { issueKey: "TEST-2", rule: "r2", file: "f2.ts", status: "parked", prNumber: null, parkReason: "Too complex", effortMin: 5, nightId: "2025-01-15-1200", updatedAt: new Date() },
      ],
    };
    const history = buildHistory(rows, baseCfg);
    expect(history.totals.awaitingApproval).toBe(1);
    expect(history.totals.parked).toBe(1);
  });

  it("computes durationMin from endedAt - startedAt", () => {
    const rows = {
      nights: [
        { id: "2025-01-15-1200", startedAt: new Date("2025-01-15T12:00:00Z"), endedAt: new Date("2025-01-15T14:30:00Z"), status: "finished" },
      ],
      summaries: [],
      items: [],
    };
    const history = buildHistory(rows, baseCfg);
    expect(history.nights[0].durationMin).toBe(150);
  });

  it("sets durationMin to null when endedAt is null", () => {
    const rows = {
      nights: [
        { id: "2025-01-15-1200", startedAt: new Date("2025-01-15T12:00:00Z"), endedAt: null, status: "running" },
      ],
      summaries: [],
      items: [],
    };
    const history = buildHistory(rows, baseCfg);
    expect(history.nights[0].durationMin).toBeNull();
  });

  it("uses summary data for night stats", () => {
    const rows = {
      nights: [
        { id: "2025-01-15-1200", startedAt: new Date("2025-01-15T12:00:00Z"), endedAt: new Date("2025-01-15T18:00:00Z"), status: "finished" },
      ],
      summaries: [
        { nightId: "2025-01-15-1200", data: { merged: 5, parked: 2, failed: 1, costUsd: 3.50, debtBefore: 100, debtAfter: 90, stoppedBy: "budget" } },
      ],
      items: [],
    };
    const history = buildHistory(rows, baseCfg);
    expect(history.nights[0].merged).toBe(5);
    expect(history.nights[0].parked).toBe(2);
    expect(history.nights[0].failed).toBe(1);
    expect(history.nights[0].costUsd).toBe(3.50);
    expect(history.nights[0].debtBefore).toBe(100);
    expect(history.nights[0].debtAfter).toBe(90);
    expect(history.nights[0].stoppedBy).toBe("budget");
  });

  it("counts from items when no summary", () => {
    const rows = {
      nights: [
        { id: "2025-01-15-1200", startedAt: new Date("2025-01-15T12:00:00Z"), endedAt: null, status: "running" },
      ],
      summaries: [], // No summary (night running or crashed)
      items: [
        { issueKey: "TEST-1", rule: "r1", file: "f1.ts", status: "merged", prNumber: 1, parkReason: null, effortMin: 5, nightId: "2025-01-15-1200", updatedAt: new Date() },
        { issueKey: "TEST-2", rule: "r2", file: "f2.ts", status: "parked", prNumber: null, parkReason: "reason", effortMin: 5, nightId: "2025-01-15-1200", updatedAt: new Date() },
        { issueKey: "TEST-3", rule: "r3", file: "f3.ts", status: "failed", prNumber: null, parkReason: null, effortMin: 5, nightId: "2025-01-15-1200", updatedAt: new Date() },
      ],
    };
    const history = buildHistory(rows, baseCfg);
    expect(history.nights[0].merged).toBe(1);
    expect(history.nights[0].parked).toBe(1);
    expect(history.nights[0].failed).toBe(1);
    expect(history.nights[0].costUsd).toBeNull();
    expect(history.nights[0].debtBefore).toBeNull();
    expect(history.nights[0].debtAfter).toBeNull();
    expect(history.nights[0].stoppedBy).toBeNull();
  });

  it("treats debtAfter < 0 as null", () => {
    const rows = {
      nights: [
        { id: "2025-01-15-1200", startedAt: new Date("2025-01-15T12:00:00Z"), endedAt: new Date("2025-01-15T18:00:00Z"), status: "finished" },
      ],
      summaries: [
        { nightId: "2025-01-15-1200", data: { debtAfter: -1 } },
      ],
      items: [],
    };
    const history = buildHistory(rows, baseCfg);
    expect(history.nights[0].debtAfter).toBeNull();
  });

  it("computes debtReducedMin as sum of max(0, before - after)", () => {
    const rows = {
      nights: [
        { id: "2025-01-15-1200", startedAt: new Date("2025-01-15T12:00:00Z"), endedAt: new Date("2025-01-15T18:00:00Z"), status: "finished" },
        { id: "2025-01-16-1200", startedAt: new Date("2025-01-16T12:00:00Z"), endedAt: new Date("2025-01-16T18:00:00Z"), status: "finished" },
      ],
      summaries: [
        { nightId: "2025-01-15-1200", data: { debtBefore: 100, debtAfter: 80 } }, // reduced 20
        { nightId: "2025-01-16-1200", data: { debtBefore: 50, debtAfter: 60 } }, // increased, reduced 0
      ],
      items: [],
    };
    const history = buildHistory(rows, baseCfg);
    expect(history.totals.debtReducedMin).toBe(20);
  });

  it("sums costUsd from nights with costs", () => {
    const rows = {
      nights: [
        { id: "2025-01-15-1200", startedAt: new Date("2025-01-15T12:00:00Z"), endedAt: new Date("2025-01-15T18:00:00Z"), status: "finished" },
        { id: "2025-01-16-1200", startedAt: new Date("2025-01-16T12:00:00Z"), endedAt: new Date("2025-01-16T18:00:00Z"), status: "finished" },
      ],
      summaries: [
        { nightId: "2025-01-15-1200", data: { costUsd: 5.5 } },
        { nightId: "2025-01-16-1200", data: { costUsd: 4.25 } },
      ],
      items: [],
    };
    const history = buildHistory(rows, baseCfg);
    expect(history.totals.costUsd).toBeCloseTo(9.75, 2);
  });

  it("builds prs from items with prNumber, sorted by updatedAt desc", () => {
    const rows = {
      nights: [
        { id: "2025-01-15-1200", startedAt: new Date("2025-01-15T12:00:00Z"), endedAt: new Date("2025-01-15T18:00:00Z"), status: "finished" },
      ],
      summaries: [],
      items: [
        { issueKey: "TEST-1", rule: "r1", file: "f1.ts", status: "merged", prNumber: 1, parkReason: null, effortMin: 5, nightId: "2025-01-15-1200", updatedAt: new Date("2025-01-15T14:00:00Z") },
        { issueKey: "TEST-2", rule: "r2", file: "f2.ts", status: "parked", prNumber: 2, parkReason: "awaiting approval: quality gate passed, PR #2", effortMin: 5, nightId: "2025-01-15-1200", updatedAt: new Date("2025-01-15T16:00:00Z") },
        { issueKey: "TEST-3", rule: "r3", file: "f3.ts", status: "queued", prNumber: null, parkReason: null, effortMin: 5, nightId: "2025-01-15-1200", updatedAt: new Date() },
      ],
    };
    const history = buildHistory(rows, baseCfg);
    expect(history.prs).toHaveLength(2);
    expect(history.prs[0].number).toBe(2); // newest first
    expect(history.prs[1].number).toBe(1);
    expect(history.prs[0].url).toBe("https://github.com/testowner/testrepo/pull/2");
    expect(history.prs[0].awaitingApproval).toBe(true);
    expect(history.prs[1].awaitingApproval).toBe(false);
  });

  it("builds queued from items with status queued, sorted by effortMin asc", () => {
    const rows = {
      nights: [
        { id: "2025-01-15-1200", startedAt: new Date("2025-01-15T12:00:00Z"), endedAt: new Date("2025-01-15T18:00:00Z"), status: "finished" },
      ],
      summaries: [],
      items: [
        { issueKey: "TEST-1", rule: "r1", file: "f1.ts", status: "queued", prNumber: null, parkReason: null, effortMin: 10, nightId: "2025-01-15-1200", updatedAt: new Date() },
        { issueKey: "TEST-2", rule: "r2", file: "f2.ts", status: "queued", prNumber: null, parkReason: null, effortMin: 5, nightId: "2025-01-15-1200", updatedAt: new Date() },
        { issueKey: "TEST-3", rule: "r3", file: "f3.ts", status: "queued", prNumber: null, parkReason: null, effortMin: 15, nightId: "2025-01-15-1200", updatedAt: new Date() },
      ],
    };
    const history = buildHistory(rows, baseCfg);
    expect(history.queued).toHaveLength(3);
    expect(history.queued[0].effortMin).toBe(5);
    expect(history.queued[1].effortMin).toBe(10);
    expect(history.queued[2].effortMin).toBe(15);
  });

  it("returns empty arrays for nights with no data", () => {
    const rows = {
      nights: [],
      summaries: [],
      items: [],
    };
    const history = buildHistory(rows, baseCfg);
    expect(history.nights).toHaveLength(0);
    expect(history.prs).toHaveLength(0);
    expect(history.queued).toHaveLength(0);
    expect(history.totals.nights).toBe(0);
  });
});
