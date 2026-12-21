import { describe, it, expect } from "vitest";
import { renderReport, type Editorial } from "./render.js";
import type { ReportData } from "./data.js";

function makeData(overrides: Partial<ReportData> = {}): ReportData {
  return {
    nightId: "night-123",
    startedAt: new Date("2024-12-22T00:00:00Z"),
    endedAt: new Date("2024-12-22T08:00:00Z"),
    status: "finished",
    debtBefore: 675,
    debtAfter: 600,
    merged: [],
    parked: [],
    failed: [],
    incidents: [],
    costUsd: 2.50,
    budgetUsd: 10,
    tirionRuns: 5,
    heartbeats: 96,
    hours: 8,
    ...overrides,
  };
}

function makeEditorial(overrides: Partial<Editorial> = {}): Editorial {
  return {
    headline: "Overnight the crew merged 5 fixes and paid down 75 minutes of debt.",
    lessons: [],
    source: "fallback",
    ...overrides,
  };
}

describe("renderReport", () => {
  it("contains the headline", () => {
    const data = makeData();
    const editorial = makeEditorial({ headline: "Test headline for the report" });
    const { html, md } = renderReport(data, editorial);
    
    expect(html).toContain("Test headline for the report");
    expect(md).toContain("Test headline for the report");
  });
  
  it("escapes <script> in a message", () => {
    const data = makeData({
      merged: [{
        issueKey: "ISSUE-123",
        rule: "python:S1234",
        file: "src/main.py",
        line: 42,
        message: "Fix includes: <script>alert('xss')</script>",
        prNumber: 123,
        prUrl: "https://github.com/owner/repo/pull/123",
        reason: null,
        attempts: 1,
      }],
    });
    const { html } = renderReport(data, makeEditorial());
    
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
  });
  
  it("shows empty state for merged when list is empty", () => {
    const data = makeData({ merged: [] });
    const { html, md } = renderReport(data, makeEditorial());
    
    expect(html).toContain("No fixes merged overnight");
    expect(md).toContain("No fixes merged overnight");
  });
  
  it("shows empty state for needs coffee when lists are empty", () => {
    const data = makeData({ parked: [], failed: [] });
    const { html, md } = renderReport(data, makeEditorial());
    
    expect(html).toContain("Nothing needs you this morning");
    expect(md).toContain("Nothing needs you this morning");
  });
  
  it("shows empty state for what went wrong when lists are empty", () => {
    const data = makeData({ incidents: [], failed: [] });
    const { html, md } = renderReport(data, makeEditorial());
    
    expect(html).toContain("Nothing broke overnight");
    expect(md).toContain("Nothing broke overnight");
  });
  
  it("bar width matches debtAfter/debtBefore (600/675 -> 88.9%)", () => {
    const data = makeData({ debtBefore: 675, debtAfter: 600 });
    const { html } = renderReport(data, makeEditorial());
    
    // 600/675 = 0.888... which rounds to 88.9%
    expect(html).toContain("width: 88.9%");
  });
  
  it("omits debt bar when debtBefore <= 0", () => {
    const data = makeData({ debtBefore: 0, debtAfter: 0 });
    const { html } = renderReport(data, makeEditorial());
    
    // No debt bar, just the merged count
    expect(html).not.toContain("Debt 0 → 0 minutes");
  });
  
  it("no text-transform uppercase in CSS", () => {
    const data = makeData();
    const { html } = renderReport(data, makeEditorial());
    
    expect(html.toLowerCase()).not.toContain("text-transform: uppercase");
  });
  
  it("md contains each merged PR link", () => {
    const data = makeData({
      merged: [
        {
          issueKey: "ISSUE-1",
          rule: "rule:1",
          file: "a.py",
          line: 1,
          message: "msg1",
          prNumber: 100,
          prUrl: "https://github.com/owner/repo/pull/100",
          reason: null,
          attempts: 1,
        },
        {
          issueKey: "ISSUE-2",
          rule: "rule:2",
          file: "b.py",
          line: 2,
          message: "msg2",
          prNumber: 200,
          prUrl: "https://github.com/owner/repo/pull/200",
          reason: null,
          attempts: 1,
        },
      ],
    });
    const { md } = renderReport(data, makeEditorial());
    
    expect(md).toContain("[#100](https://github.com/owner/repo/pull/100)");
    expect(md).toContain("[#200](https://github.com/owner/repo/pull/200)");
  });
  
  it("includes lessons in HTML and MD when present", () => {
    const editorial = makeEditorial({
      lessons: [
        "Avoid using MD5 for security-sensitive operations",
        "Always test edge cases before parking items",
      ],
    });
    const { html, md } = renderReport(makeData(), editorial);
    
    expect(html).toContain("Avoid using MD5 for security-sensitive operations");
    expect(md).toContain("Avoid using MD5 for security-sensitive operations");
  });
  
  it("omits Lessons section when empty", () => {
    const editorial = makeEditorial({ lessons: [] });
    const { html, md } = renderReport(makeData(), editorial);
    
    expect(html).not.toContain("Lessons");
    expect(md).not.toContain("### Lessons");
  });
});
