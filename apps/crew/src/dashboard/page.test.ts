import { describe, it, expect } from "vitest";
import { renderDashboardPage } from "./page.js";

describe("renderDashboardPage", () => {
  it("returns a static HTML document", () => {
    const html = renderDashboardPage();
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("<html");
    expect(html).toContain("</html>");
  });

  it("opens EventSource to /api/stream", () => {
    const html = renderDashboardPage();
    expect(html).toContain('new EventSource("/api/stream")');
  });

  it("does not contain text-transform uppercase", () => {
    const html = renderDashboardPage();
    expect(html).not.toContain("text-transform: uppercase");
    expect(html).not.toContain("text-transform:uppercase");
  });

  it("has prefers-reduced-motion rule", () => {
    const html = renderDashboardPage();
    expect(html).toContain("@media (prefers-reduced-motion: reduce)");
  });

  it("uses specified CSS custom properties", () => {
    const html = renderDashboardPage();
    expect(html).toContain("--black: #000000");
    expect(html).toContain("--graphite: #16151C");
    expect(html).toContain("--ghost: #B9A7F5");
    expect(html).toContain("--mist: #EEEAF8");
    expect(html).toContain("--dusk: #8C87A0");
    expect(html).toContain("--rose: #E39AB0");
  });

  it("uses specified font stack", () => {
    const html = renderDashboardPage();
    expect(html).toContain("-apple-system");
    expect(html).toContain("BlinkMacSystemFont");
    expect(html).toContain("SF Pro Display");
    expect(html).toContain("system-ui");
  });

  it("has visible focus outlines in --ghost", () => {
    const html = renderDashboardPage();
    expect(html).toContain(":focus-visible");
    expect(html).toContain("outline: 2px solid var(--ghost)");
  });

  it("has max-width 1120px container", () => {
    const html = renderDashboardPage();
    expect(html).toContain("max-width: 1120px");
  });

  it("renders Mission Control title", () => {
    const html = renderDashboardPage();
    expect(html).toContain("Mission Control");
  });

  it("has inline CSS (no external stylesheets)", () => {
    const html = renderDashboardPage();
    expect(html).toContain("<style>");
    expect(html).not.toContain('<link rel="stylesheet"');
    expect(html).not.toContain("<link");
  });

  it("has inline JS (no external scripts)", () => {
    const html = renderDashboardPage();
    expect(html).toContain("<script>");
    expect(html).not.toContain('<script src="');
  });

  it("uses monospace font stack for file paths", () => {
    const html = renderDashboardPage();
    expect(html).toContain("ui-monospace");
    expect(html).toContain("SF Mono");
  });

  it("uses tabular-nums for numbers", () => {
    const html = renderDashboardPage();
    expect(html).toContain("font-variant-numeric: tabular-nums");
  });

  it("shows 'Debt not measured yet' when debt.before is 0", () => {
    const html = renderDashboardPage();
    expect(html).toContain("Debt not measured yet");
  });

  it("shows '$X spent' when budgetUsd is 0", () => {
    const html = renderDashboardPage();
    expect(html).toContain(" spent");
  });

  it("wraps PR table in overflow-x auto container", () => {
    const html = renderDashboardPage();
    expect(html).toContain("overflow-x: auto");
  });

  it("shows awaiting approval text in browser script for PR pills", () => {
    const html = renderDashboardPage();
    expect(html).toContain("awaiting approval");
  });

  it("hides Rule column under 600px", () => {
    const html = renderDashboardPage();
    expect(html).toContain(".rule-col");
    expect(html).toContain("max-width: 600px");
  });

  it("applies word-break to file cells", () => {
    const html = renderDashboardPage();
    expect(html).toContain("word-break: break-all");
  });

  it("contains How Moonlighter works and no onclick attributes", () => {
    const html = renderDashboardPage();
    expect(html).toContain("How Moonlighter works");
    expect(html).not.toContain("onclick=");
  });

  it("every inline script is valid JavaScript", () => {
    const html = renderDashboardPage();
    const scriptRegex = /<script[^>]*>([\s\S]*?)<\/script>/gi;
    const scripts = [...html.matchAll(scriptRegex)];
    for (const match of scripts) {
      const body = match[1];
      // eslint-disable-next-line @typescript-eslint/no-implied-eval
      expect(() => new Function(body)).not.toThrow();
    }
  });

  it("does not reference undefined explainerHtml or explainerCss in browser scripts", () => {
    const html = renderDashboardPage();
    expect(html).not.toContain("= explainerHtml");
    expect(html).not.toContain("= explainerCss");
  });

  it("hides scrollbars with CSS", () => {
    const html = renderDashboardPage();
    expect(html).toContain("scrollbar-width: none");
    expect(html).toContain("::-webkit-scrollbar");
  });

  it("fetches /api/history during initialisation", () => {
    const html = renderDashboardPage();
    // The init function calls fetchHistory() on page load
    expect(html).toContain("function init()");
    // Verify fetchHistory is called within init
    expect(html).toMatch(/function init\([\s\S]*?fetchHistory\(\)/);
  });

  it("does not declare a variable named 'history' to avoid shadowing browser History API", () => {
    const html = renderDashboardPage();
    // Should not match 'let history', 'const history', or 'var history'
    expect(html).not.toMatch(/\b(let|const|var)\s+history\b/);
  });

  it("uses window.history.replaceState explicitly for History API calls", () => {
    const html = renderDashboardPage();
    expect(html).toContain("window.history.replaceState");
  });
});
