import { describe, it, expect } from "vitest";
import {
  parseTime,
  parseLines,
  computeSpansAndGaps,
  extractHeartbeatData,
  evaluateChecks,
} from "./verify-run.mjs";

describe("parseTime", () => {
  it("parses epoch milliseconds (number)", () => {
    const ts = 1797831963830;
    expect(parseTime(ts)).toBe(ts);
  });

  it("parses ISO-8601 date string", () => {
    const ts = 1797831963830;
    const iso = new Date(ts).toISOString();
    expect(parseTime(iso)).toBe(ts);
  });

  it("throws on invalid time", () => {
    expect(() => parseTime("invalid")).toThrow();
    expect(() => parseTime(null)).toThrow();
  });
});

describe("parseLines", () => {
  it("parses valid JSON lines", () => {
    const content = `{"level":30,"time":1000,"msg":"test"}
{"level":30,"time":2000,"msg":"test2"}`;
    const { lines, malformed } = parseLines(content);
    
    expect(lines).toHaveLength(2);
    expect(lines[0].msg).toBe("test");
    expect(lines[0]._parsedTime).toBe(1000);
    expect(lines[1].msg).toBe("test2");
    expect(lines[1]._parsedTime).toBe(2000);
    expect(malformed).toBe(0);
  });

  it("counts malformed lines", () => {
    const content = `{"valid": true}
not json
also invalid
{"valid": 2}`;
    const { lines, malformed } = parseLines(content);
    
    expect(lines).toHaveLength(2);
    expect(malformed).toBe(2);
  });

  it("extracts nightIds", () => {
    const content = `{"time":1000,"nightId":"night-1","msg":"test"}
{"time":2000,"nightId":"night-2","msg":"test"}
{"time":3000,"msg":"no nightId"}`;
    const { nightIds } = parseLines(content);
    
    expect(nightIds.size).toBe(2);
    expect(nightIds.has("night-1")).toBe(true);
    expect(nightIds.has("night-2")).toBe(true);
  });

  it("tracks heartbeat lines", () => {
    const content = `{"time":1000,"msg":"heartbeat","costUsd":10}
{"time":2000,"msg":"other"}
{"time":3000,"msg":"heartbeat","costUsd":20}`;
    const { heartbeats } = parseLines(content);
    
    expect(heartbeats).toHaveLength(2);
    expect(heartbeats[0].costUsd).toBe(10);
    expect(heartbeats[1].costUsd).toBe(20);
  });

  it("counts event types", () => {
    const content = `{"time":1000,"event":"night.started"}
{"time":2000,"event":"night.continued"}
{"time":3000,"event":"night.started"}
{"time":4000,"event":"other.event"}
{"time":5000,"event":"item.merged"}`;
    const { events } = parseLines(content);
    
    expect(events["night.started"]).toBe(2);
    expect(events["night.continued"]).toBe(1);
    expect(events["item.merged"]).toBe(1);
    expect(events["item.failed"]).toBe(0);
  });
});

describe("computeSpansAndGaps", () => {
  it("computes span and gap on 3-line fixture", () => {
    const lines = [
      { _parsedTime: new Date("2025-01-01T10:00:00Z").getTime() },
      { _parsedTime: new Date("2025-01-01T10:05:00Z").getTime() },
      { _parsedTime: new Date("2025-01-01T10:10:00Z").getTime() },
    ];
    
    const { first, last, span, largestGap } = computeSpansAndGaps(lines);
    
    expect(first).toBe("2025-01-01T10:00:00.000Z");
    expect(last).toBe("2025-01-01T10:10:00.000Z");
    expect(span.hours).toBe(0);
    expect(span.minutes).toBe(10);
    expect(largestGap.gapMin).toBe(5);
  });

  it("returns empty for no lines", () => {
    const result = computeSpansAndGaps([]);
    expect(result).toEqual({});
  });

  it("returns empty for lines without time", () => {
    const result = computeSpansAndGaps([{ msg: "test" }]);
    expect(result).toEqual({});
  });

  it("sorts lines by time before computing gap", () => {
    const lines = [
      { _parsedTime: new Date("2025-01-01T10:10:00Z").getTime() },
      { _parsedTime: new Date("2025-01-01T10:00:00Z").getTime() },
      { _parsedTime: new Date("2025-01-01T10:05:00Z").getTime() },
    ];
    
    const { largestGap } = computeSpansAndGaps(lines);
    expect(largestGap.gapMin).toBe(5);
  });
});

describe("extractHeartbeatData", () => {
  it("extracts data from top level", () => {
    const hb = { costUsd: 10.5, merged: 5, parked: 2 };
    const result = extractHeartbeatData(hb);
    
    expect(result.costUsd).toBe(10.5);
    expect(result.merged).toBe(5);
    expect(result.parked).toBe(2);
  });

  it("extracts data from data field", () => {
    const hb = { data: { costUsd: 10.5, merged: 5, parked: 2 } };
    const result = extractHeartbeatData(hb);
    
    expect(result.costUsd).toBe(10.5);
    expect(result.merged).toBe(5);
    expect(result.parked).toBe(2);
  });

  it("prefers data field when both exist", () => {
    const hb = { costUsd: 1, merged: 1, parked: 1, data: { costUsd: 10, merged: 5, parked: 2 } };
    const result = extractHeartbeatData(hb);
    
    expect(result.costUsd).toBe(10);
    expect(result.merged).toBe(5);
    expect(result.parked).toBe(2);
  });
});

describe("evaluateChecks", () => {
  it("6h10m log with 5-minute heartbeats passes all checks", () => {
    // Create a 6h10m span with 5-minute intervals
    const startTime = new Date("2025-01-01T10:00:00Z").getTime();
    const lines = [];
    for (let i = 0; i <= 74; i++) { // 74 * 5min = 370min = 6h10m
      lines.push({ _parsedTime: startTime + i * 5 * 60 * 1000 });
    }
    const { span, largestGap } = computeSpansAndGaps(lines);
    
    const events = {
      "night.started": 1,
      "night.continued": 0,
      "night.finished": 1,
      "pr.opened": 0,
      "item.merged": 0,
      "item.parked": 0,
      "item.failed": 0,
      "item.requeued": 0,
    };
    
    const nightIds = new Set(["night-1"]);
    
    const checks = evaluateChecks({ span, largestGap, events, nightIds });
    
    const spanCheck = checks.find(c => c.name === "SPAN");
    expect(spanCheck.passed).toBe(true);
    expect(spanCheck.reason).toContain(">= 6h");
    
    const contCheck = checks.find(c => c.name === "CONTINUOUS");
    expect(contCheck.passed).toBe(true);
    expect(contCheck.reason).toContain("<= 15m");
    
    const startedCheck = checks.find(c => c.name === "STARTED");
    expect(startedCheck.passed).toBe(true);
    
    const singleCheck = checks.find(c => c.name === "SINGLE_NIGHT");
    expect(singleCheck.passed).toBe(true);
  });

  it("log with 40-minute gap fails CONTINUOUS", () => {
    const startTime = new Date("2025-01-01T10:00:00Z").getTime();
    const lines = [
      { _parsedTime: startTime },
      { _parsedTime: startTime + 10 * 60 * 1000 }, // 10 minutes
      { _parsedTime: startTime + 50 * 60 * 1000 }, // 40-minute gap from previous
      { _parsedTime: startTime + 60 * 60 * 1000 },
    ];
    
    const { span, largestGap } = computeSpansAndGaps(lines);
    
    const events = {
      "night.started": 1,
      "night.continued": 0,
      "night.finished": 1,
      "pr.opened": 0,
      "item.merged": 0,
      "item.parked": 0,
      "item.failed": 0,
      "item.requeued": 0,
    };
    
    const nightIds = new Set(["night-1"]);
    
    const checks = evaluateChecks({ span, largestGap, events, nightIds });
    
    const contCheck = checks.find(c => c.name === "CONTINUOUS");
    expect(contCheck.passed).toBe(false);
    expect(contCheck.reason).toContain("> 15m");
  });

  it("mark SINGLE_NIGHT as SKIP when no nightId", () => {
    const span = { hours: 7, minutes: 0, ms: 7 * 60 * 60 * 1000 };
    const largestGap = { gapMin: 5 };
    const events = {
      "night.started": 1,
      "night.continued": 0,
      "night.finished": 1,
      "pr.opened": 0,
      "item.merged": 0,
      "item.parked": 0,
      "item.failed": 0,
      "item.requeued": 0,
    };
    const nightIds = new Set();
    
    const checks = evaluateChecks({ span, largestGap, events, nightIds });
    
    const singleCheck = checks.find(c => c.name === "SINGLE_NIGHT");
    expect(singleCheck.skipped).toBe(true);
  });

  it("fails STARTED when no night.started or night.continued", () => {
    const span = { hours: 7, minutes: 0, ms: 7 * 60 * 60 * 1000 };
    const largestGap = { gapMin: 5 };
    const events = {
      "night.started": 0,
      "night.continued": 0,
      "night.finished": 0,
      "pr.opened": 0,
      "item.merged": 0,
      "item.parked": 0,
      "item.failed": 0,
      "item.requeued": 0,
    };
    const nightIds = new Set(["night-1"]);
    
    const checks = evaluateChecks({ span, largestGap, events, nightIds });
    
    const startedCheck = checks.find(c => c.name === "STARTED");
    expect(startedCheck.passed).toBe(false);
    expect(startedCheck.reason).toContain("no night.started or night.continued");
  });

  it("fails SINGLE_NIGHT when multiple nightIds", () => {
    const span = { hours: 7, minutes: 0, ms: 7 * 60 * 60 * 1000 };
    const largestGap = { gapMin: 5 };
    const events = {
      "night.started": 1,
      "night.continued": 0,
      "night.finished": 1,
      "pr.opened": 0,
      "item.merged": 0,
      "item.parked": 0,
      "item.failed": 0,
      "item.requeued": 0,
    };
    const nightIds = new Set(["night-1", "night-2"]);
    
    const checks = evaluateChecks({ span, largestGap, events, nightIds });
    
    const singleCheck = checks.find(c => c.name === "SINGLE_NIGHT");
    expect(singleCheck.passed).toBe(false);
    expect(singleCheck.reason).toContain("2 nightIds");
  });
});
