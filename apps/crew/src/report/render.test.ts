import { describe, it, expect } from "vitest";
import { renderReport, type Editorial, debtPart, mergedPart, shortReason } from "./render.js";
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
    awaitingApproval: [],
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

describe("debtPart", () => {
  it("returns 'fell' when after < before", () => {
    expect(debtPart(655, 645)).toBe("Debt fell from 655 to 645 minutes.");
  });
  
  it("returns 'rose' when after > before", () => {
    expect(debtPart(645, 650)).toBe("Debt rose from 645 to 650 minutes.");
  });
  
  it("returns 'held' when equal", () => {
    expect(debtPart(645, 645)).toBe("Debt held at 645 minutes.");
  });
});

describe("mergedPart", () => {
  it("returns singular for 1", () => {
    expect(mergedPart(1)).toBe("1 fix merged.");
  });
  
  it("returns plural for 0", () => {
    expect(mergedPart(0)).toBe("0 fixes merged.");
  });
  
  it("returns plural for 11", () => {
    expect(mergedPart(11)).toBe("11 fixes merged.");
  });
});

describe("shortReason", () => {
  it("leaves short reason unchanged", () => {
    expect(shortReason("review rejected: short")).toBe("review rejected: short");
  });
  
  it("collapses whitespace and removes code fences", () => {
    const longReason = `This is a very long reason that spans multiple lines and contains a code fence:\n\n\`\`\`python\ndef example():\n    return 42\n\`\`\`\n\nAnd more text after that to make it longer than 160 characters so we can test the truncation logic properly and ensure it works as expected in all cases.`;
    const result = shortReason(longReason);
    expect(result.length).toBeLessThanOrEqual(161);
    expect(result).toContain("…");
    expect(result).not.toContain("\n");
    expect(result).not.toContain("```");
  });
  
  it("removes backticks", () => {
    expect(shortReason("use `backticks` here")).toBe("use backticks here");
  });
});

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
  
  it("omits debt bar when debtBefore <= 0", () => {
    const data = makeData({ debtBefore: 0, debtAfter: 0 });
    const { html } = renderReport(data, makeEditorial());
    
    // No debt bar, just the merged count
    expect(html).not.toContain("Debt fell from 0 to 0 minutes");
    expect(html).toContain("0 fixes merged");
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
  
  describe("design polish - masthead", () => {
    it("renders masthead with title on left and date on right", () => {
      const data = makeData();
      const { html } = renderReport(data, makeEditorial());
      
      expect(html).toContain("The Night Shift Gazette");
      expect(html).toContain('<div class="masthead">');
      expect(html).toContain('<span class="masthead-title">The Night Shift Gazette</span>');
      expect(html).toContain('<span class="masthead-date">');
      // Date format from toLocaleDateString: "Sunday, December 22"
      expect(html).toContain("December 22");
    });
    
    it("uses flex with space-between in masthead CSS", () => {
      const data = makeData();
      const { html } = renderReport(data, makeEditorial());
      
      expect(html).toContain(".masthead");
      expect(html).toContain("display: flex");
      expect(html).toContain("justify-content: space-between");
    });
  });
  
  describe("design polish - debt bar", () => {
    it("renders remaining debt as dim ghost at 25% opacity", () => {
      const data = makeData({ debtBefore: 100, debtAfter: 80 });
      const { html } = renderReport(data, makeEditorial());
      
      expect(html).toContain("rgba(185, 167, 245, 0.25)");
      expect(html).toContain(".debt-bar-remaining");
    });
    
    it("renders paid-down debt as solid ghost", () => {
      const data = makeData({ debtBefore: 100, debtAfter: 80 });
      const { html } = renderReport(data, makeEditorial());
      
      expect(html).toContain(".debt-bar-paid");
    });
    
    it("renders minimum 2% width for remaining debt when > 0", () => {
      const data = makeData({ debtBefore: 100, debtAfter: 1 });
      const { html } = renderReport(data, makeEditorial());
      
      // 1/100 = 1%, but should be capped at minimum 2%
      expect(html).toContain("width: 2.0%");
    });
    
    it("renders minimum 2% width for paid-down when > 0", () => {
      const data = makeData({ debtBefore: 100, debtAfter: 99 });
      const { html } = renderReport(data, makeEditorial());
      
      // (100-99)/100 = 1%, but should be capped at minimum 2%
      expect(html).toContain("width: 2.0%");
    });
    
    it("uses new caption text format", () => {
      const data = makeData({ 
        debtBefore: 675, 
        debtAfter: 600, 
        merged: [
          { issueKey: "I1", rule: "r", file: "f", line: 1, message: "m", prNumber: null, prUrl: null, reason: null, attempts: 1 },
          { issueKey: "I2", rule: "r", file: "f", line: 2, message: "m", prNumber: null, prUrl: null, reason: null, attempts: 1 },
          { issueKey: "I3", rule: "r", file: "f", line: 3, message: "m", prNumber: null, prUrl: null, reason: null, attempts: 1 },
          { issueKey: "I4", rule: "r", file: "f", line: 4, message: "m", prNumber: null, prUrl: null, reason: null, attempts: 1 },
          { issueKey: "I5", rule: "r", file: "f", line: 5, message: "m", prNumber: null, prUrl: null, reason: null, attempts: 1 },
        ] 
      });
      const { html } = renderReport(data, makeEditorial());
      
      expect(html).toContain("Debt fell from 675 to 600 minutes. 5 fixes merged.");
      expect(html).not.toContain("→");
    });
    
    it("renders 'Debt held at' when debtBefore equals debtAfter", () => {
      const data = makeData({ debtBefore: 645, debtAfter: 645, merged: [] });
      const { html, md } = renderReport(data, makeEditorial());
      
      expect(html).toContain("Debt held at 645 minutes.");
      expect(html).not.toContain("fell");
      expect(md).toContain("**Debt held at 645 minutes.**");
      expect(md).not.toContain("fell");
    });
    
    it("tracks the nights starting debt as graphite background", () => {
      const data = makeData({ debtBefore: 100, debtAfter: 80 });
      const { html } = renderReport(data, makeEditorial());
      
      expect(html).toContain("background: var(--graphite)");
    });
  });
  
  describe("design polish - merged rows layout", () => {
    it("renders file:line and PR link on same line with flex", () => {
      const data = makeData({
        merged: [{
          issueKey: "ISSUE-1",
          rule: "python:S4790",
          file: "src/hash.py",
          line: 42,
          message: "Use secure hash",
          prNumber: 100,
          prUrl: "https://github.com/owner/repo/pull/100",
          reason: null,
          attempts: 1,
        }],
      });
      const { html } = renderReport(data, makeEditorial());
      
      expect(html).toContain('<div class="item-header">');
      expect(html).toContain('<span class="item-location">src/hash.py:42</span>');
      expect(html).toContain("#100");
    });
    
    it("uses monospace font for file:line", () => {
      const data = makeData({
        merged: [{
          issueKey: "ISSUE-1",
          rule: "python:S4790",
          file: "src/hash.py",
          line: 42,
          message: "Use secure hash",
          prNumber: 100,
          prUrl: "https://github.com/owner/repo/pull/100",
          reason: null,
          attempts: 1,
        }],
      });
      const { html } = renderReport(data, makeEditorial());
      
      expect(html).toContain("ui-monospace");
      expect(html).toContain("14px");
    });
    
    it("shows rule and message on second line at 13px", () => {
      const data = makeData({
        merged: [{
          issueKey: "ISSUE-1",
          rule: "python:S4790",
          file: "src/hash.py",
          line: 42,
          message: "Use secure hash",
          prNumber: 100,
          prUrl: "https://github.com/owner/repo/pull/100",
          reason: null,
          attempts: 1,
        }],
      });
      const { html } = renderReport(data, makeEditorial());
      
      expect(html).toContain('<div class="item-rule-message">python:S4790: Use secure hash</div>');
    });
    
    it("adds 20px between rows", () => {
      const data = makeData();
      const { html } = renderReport(data, makeEditorial());
      
      expect(html).toContain("margin-bottom: 20px");
    });
  });
  
  describe("design polish - needs coffee rows", () => {
    it("shows reason instead of message for parked items", () => {
      const data = makeData({
        parked: [{
          issueKey: "ISSUE-2",
          rule: "javascript:S1442",
          file: "app.js",
          line: 10,
          message: "Fix needed",
          prNumber: null,
          prUrl: null,
          reason: "Too complex for auto-fix",
          attempts: 2,
        }],
      });
      const { html } = renderReport(data, makeEditorial());
      
      expect(html).toContain("Too complex for auto-fix");
    });
    
    it("uses same flex layout as merged rows", () => {
      const data = makeData({
        parked: [{
          issueKey: "ISSUE-2",
          rule: "javascript:S1442",
          file: "app.js",
          line: 10,
          message: "Fix needed",
          prNumber: null,
          prUrl: null,
          reason: "Too complex",
          attempts: 2,
        }],
      });
      const { html } = renderReport(data, makeEditorial());
      
      expect(html).toContain('<div class="item-header">');
      expect(html).toContain('<span class="item-location">app.js:10</span>');
    });
    
    it("shows failed items in 'Needs your coffee'", () => {
      const data = makeData({
        parked: [],
        failed: [{
          issueKey: "ISSUE-3",
          rule: "typescript:S1234",
          file: "ts/file.ts",
          line: 55,
          message: "Type error",
          prNumber: null,
          prUrl: null,
          reason: "Build failed",
          attempts: 3,
        }],
      });
      const { html, md } = renderReport(data, makeEditorial());
      
      expect(html).toContain("ts/file.ts:55");
      expect(html).toContain("Build failed");
      expect(md).toContain("ts/file.ts:55");
      expect(md).toContain("Build failed");
    });
  });
  
  describe("design polish - incidents", () => {
    it("renders incidents in 'What went wrong'", () => {
      const data = makeData({
        incidents: [{
          issueKey: "POST-1",
          prNumber: 200,
          revertPr: 201,
        }],
      });
      const { html, md } = renderReport(data, makeEditorial());
      
      expect(html).toContain("Post-merge failure on PR #200");
      expect(md).toContain("Post-merge failure on PR #200");
    });
  });
  
  describe("design polish - cost bar", () => {
    it("uses 2px track height", () => {
      const data = makeData({ budgetUsd: 10, costUsd: 2.5 });
      const { html } = renderReport(data, makeEditorial());
      
      expect(html).toContain("height: 2px");
    });
    
    it("fills ghost color for cost/budget ratio", () => {
      const data = makeData({ budgetUsd: 10, costUsd: 2.5 });
      const { html } = renderReport(data, makeEditorial());
      
      expect(html).toContain("background: var(--ghost)");
      // 2.5 / 10 = 25%
      expect(html).toContain("width: 25.0%");
    });
    
    it("caps cost bar at 100%", () => {
      const data = makeData({ budgetUsd: 10, costUsd: 50 }); // 500% over budget
      const { html } = renderReport(data, makeEditorial());
      
      expect(html).toContain("width: 100.0%");
    });
    
    it("shows $X spent without of $Y budget when budget is 0", () => {
      const data = makeData({ budgetUsd: 0, costUsd: 2.50 });
      const { html, md } = renderReport(data, makeEditorial());
      
      // Should show "$2.50 spent" not "$2.50 of $0.00 budget"
      expect(html).toContain("$2.50 spent");
      expect(html).not.toContain("of $0.00 budget");
      expect(md).toContain("$2.50 spent");
      expect(md).not.toContain("of $0.00 budget");
      
      // Cost section should not contain the cost bar (no <div class="cost-bar-track"> in HTML body)
      // Extract the cost section from the HTML body (after </style>)
      const bodyStart = html.indexOf("</style>");
      const body = html.slice(bodyStart);
      expect(body).not.toContain("<div class=\"cost-bar-track\">");
    });
  });
  
  describe("awaiting approval section", () => {
    it("renders awaiting approval section above needs coffee in HTML", () => {
      const data = makeData({
        awaitingApproval: [{
          issueKey: "ISSUE-1",
          rule: "python:S1763",
          file: "src/auth.py",
          line: 42,
          message: "Fix this",
          prNumber: 100,
          prUrl: "https://github.com/demo/demo/pull/100",
          reason: "awaiting approval: quality gate passed, PR #100",
          attempts: 1,
        }],
        parked: [{
          issueKey: "ISSUE-2",
          rule: "other:S9999",
          file: "other.py",
          line: 10,
          message: "Other issue",
          prNumber: null,
          prUrl: null,
          reason: "Too complex",
          attempts: 1,
        }],
      });
      const { html } = renderReport(data, makeEditorial());
      
      expect(html).toContain("Ready for your approval");
      expect(html).toContain("These passed the SonarQube quality gate but touch rules a human must sign off");
      expect(html).toContain("src/auth.py:42");
      
      // Verify section order: merged, then awaiting approval, then needs coffee
      const awaitingIdx = html.indexOf("Ready for your approval");
      const needsCoffeeIdx = html.indexOf("Needs your coffee");
      expect(awaitingIdx).toBeLessThan(needsCoffeeIdx);
    });
    
    it("renders awaiting approval section in Markdown", () => {
      const data = makeData({
        awaitingApproval: [{
          issueKey: "ISSUE-1",
          rule: "python:S1763",
          file: "src/auth.py",
          line: 42,
          message: "Fix this",
          prNumber: 100,
          prUrl: "https://github.com/demo/demo/pull/100",
          reason: "awaiting approval: quality gate passed, PR #100",
          attempts: 1,
        }],
      });
      const { md } = renderReport(data, makeEditorial());
      
      expect(md).toContain("### Ready for your approval");
      expect(md).toContain("These passed the SonarQube quality gate but touch rules a human must sign off");
      expect(md).toContain("src/auth.py:42");
      expect(md).toContain("[#100](https://github.com/demo/demo/pull/100)");
    });
    
    it("hides awaiting approval section when empty", () => {
      const data = makeData({ awaitingApproval: [] });
      const { html, md } = renderReport(data, makeEditorial());
      
      expect(html).not.toContain("Ready for your approval");
      expect(md).not.toContain("### Ready for your approval");
    });
    
    it("shows PR link for awaiting approval items", () => {
      const data = makeData({
        awaitingApproval: [{
          issueKey: "ISSUE-1",
          rule: "python:S1763",
          file: "src/auth.py",
          line: 42,
          message: "Fix this",
          prNumber: 100,
          prUrl: "https://github.com/demo/demo/pull/100",
          reason: "awaiting approval: quality gate passed, PR #100",
          attempts: 1,
        }],
      });
      const { html } = renderReport(data, makeEditorial());
      
      expect(html).toContain("<a href=\"https://github.com/demo/demo/pull/100\">");
      expect(html).toContain("#100");
    });
  });
});
