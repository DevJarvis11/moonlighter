import type { ReportData } from "./data.js";

/**
 * Escapes HTML special characters to prevent XSS and rendering issues.
 */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export interface Editorial {
  headline: string;
  lessons: string[];
  source: "agent" | "fallback";
}

/**
 * Renders the morning report as HTML and Markdown.
 * Pure function - no side effects.
 */
export function renderReport(
  data: ReportData,
  editorial: Editorial
): { html: string; md: string } {
  const html = renderHtml(data, editorial);
  const md = renderMd(data, editorial);
  return { html, md };
}

/**
 * Formats a date as "Tuesday 22 December" style.
 */
function formatDate(date: Date): string {
  return date.toLocaleDateString("en-US", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

function renderHtml(data: ReportData, editorial: Editorial): string {
  const dateStr = formatDate(new Date(data.startedAt));
  // Debt bar: remaining debt (dim) + paid down (solid)
  const debtRemainingWidth = data.debtBefore > 0 && data.debtAfter > 0
    ? Math.max(2, (data.debtAfter / data.debtBefore) * 100)
    : 0;
  const debtPaidWidth = data.debtBefore > 0 && data.debtBefore > data.debtAfter
    ? Math.max(2, ((data.debtBefore - data.debtAfter) / data.debtBefore) * 100)
    : 0;
  const costBarWidth = data.budgetUsd > 0 ? Math.min(100, (data.costUsd / data.budgetUsd) * 100) : 0;
  
  const needsCoffee = [...data.parked, ...data.failed];
  const mergedCount = data.merged.length;
  
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>The Night Shift Gazette - ${dateStr}</title>
  <style>
    :root {
      --black: #000000;
      --graphite: #16151C;
      --ghost: #B9A7F5;
      --mist: #EEEAF8;
      --dusk: #8C87A0;
      --rose: #E39AB0;
      --font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Segoe UI Variable", system-ui, sans-serif;
    }
    
    * {
      margin: 0;
      padding: 0;
      box-sizing: border-box;
    }
    
    body {
      font-family: var(--font-family);
      font-size: 15px;
      font-weight: 400;
      background: var(--black);
      color: var(--mist);
      line-height: 1.5;
      padding: 40px 20px;
    }
    
    .container {
      max-width: 680px;
      margin: 0 auto;
    }
    
    .masthead {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 32px;
    }
    
    .masthead-title {
      font-size: 15px;
      font-weight: 600;
      color: var(--mist);
    }
    
    .masthead-date {
      font-size: 15px;
      color: var(--dusk);
    }
    
    .headline {
      font-size: 40px;
      font-weight: 600;
      letter-spacing: -0.02em;
      color: var(--mist);
      margin-bottom: 64px;
      line-height: 1.2;
    }
    
    .debt-section {
      margin-bottom: 64px;
    }
    
    .debt-bar-track {
      width: 100%;
      height: 6px;
      background: var(--graphite);
      border-radius: 999px;
      overflow: hidden;
      margin-bottom: 12px;
      display: flex;
    }
    
    .debt-bar-remaining {
      height: 100%;
      background: rgba(185, 167, 245, 0.25);
      border-radius: 999px 0 0 999px;
      width: ${debtRemainingWidth.toFixed(1)}%;
    }
    
    .debt-bar-paid {
      height: 100%;
      background: var(--ghost);
      border-radius: 0 999px 999px 0;
      width: ${debtPaidWidth.toFixed(1)}%;
    }
    
    .debt-meta {
      font-size: 15px;
      color: var(--mist);
      font-variant-numeric: tabular-nums;
    }
    
    .section {
      margin-bottom: 64px;
    }
    
    .section-heading {
      font-size: 17px;
      font-weight: 600;
      color: var(--mist);
      margin-bottom: 24px;
    }
    
    .item-list {
      list-style: none;
    }
    
    .item {
      margin-bottom: 20px;
    }
    
    .item-header {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
    }
    
    .item-location {
      font-family: ui-monospace, "SF Mono", SFMono-Regular, Menlo, monospace;
      font-size: 14px;
      color: var(--mist);
      font-variant-numeric: tabular-nums;
    }
    
    .item-rule-message {
      font-size: 13px;
      color: var(--dusk);
      margin-top: 4px;
    }
    
    .item-pr-link {
      font-size: 14px;
    }
    
    .item-pr-link a {
      color: var(--ghost);
      text-decoration: none;
      font-family: ui-monospace, "SF Mono", SFMono-Regular, Menlo, monospace;
    }
    
    .item-pr-link a:hover {
      text-decoration: underline;
    }
    
    .item-pr-link a:focus-visible {
      outline: 2px solid var(--ghost);
      outline-offset: 2px;
    }
    
    .item-reason {
      font-size: 13px;
      color: var(--dusk);
      margin-top: 4px;
    }
    
    .incident-item {
      color: var(--rose);
    }
    
    .incident-item .item-message {
      font-size: 15px;
    }
    
    .cost-section {
      margin-bottom: 64px;
    }
    
    .cost-bar-track {
      width: 100%;
      height: 2px;
      background: var(--graphite);
      border-radius: 999px;
      overflow: hidden;
      margin-top: 12px;
    }
    
    .cost-bar-fill {
      height: 100%;
      background: var(--ghost);
      border-radius: 999px;
      width: ${costBarWidth.toFixed(1)}%;
    }
    
    .cost-text {
      font-size: 15px;
      color: var(--mist);
      margin-bottom: 8px;
      font-variant-numeric: tabular-nums;
    }
    
    .cost-stats {
      font-size: 13px;
      color: var(--dusk);
      margin-top: 8px;
    }
    
    .lessons-list {
      list-style: none;
    }
    
    .lessons-list li {
      margin-bottom: 12px;
      font-size: 15px;
      color: var(--mist);
    }
    
    .empty-state {
      font-size: 15px;
      color: var(--dusk);
    }
    
    .footer {
      font-size: 13px;
      color: var(--dusk);
      margin-top: 100px;
    }
    
    @media (max-width: 720px) {
      body {
        padding: 24px 20px;
      }
      
      .headline {
        font-size: 32px;
      }
    }
    
    @media (prefers-reduced-motion) {
      * {
        animation: none;
        transition: none;
      }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="masthead">
      <span class="masthead-title">The Night Shift Gazette</span>
      <span class="masthead-date">${dateStr}</span>
    </div>
    
    <h1 class="headline">${escapeHtml(editorial.headline)}</h1>
    
    ${data.debtBefore > 0 ? `
    <div class="debt-section">
      <div class="debt-bar-track">
        ${debtRemainingWidth > 0 ? `<div class="debt-bar-remaining"></div>` : ""}
        ${debtPaidWidth > 0 ? `<div class="debt-bar-paid"></div>` : ""}
      </div>
      <div class="debt-meta">
        Debt fell from ${String(data.debtBefore)} to ${String(data.debtAfter)} minutes. ${String(mergedCount)} fixes merged.
      </div>
    </div>
    ` : `
    <div class="debt-section">
      <div class="debt-meta">
        ${String(mergedCount)} fixes merged
      </div>
    </div>
    `}
    
    ${data.merged.length > 0 ? `
    <div class="section">
      <h2 class="section-heading">Merged</h2>
      <ul class="item-list">
        ${data.merged.map(item => `
          <li class="item">
            <div class="item-header">
              <span class="item-location">${escapeHtml(item.file)}:${String(item.line)}</span>
              ${item.prNumber ? `<span class="item-pr-link"><a href="${item.prUrl ?? ""}">#${String(item.prNumber)}</a></span>` : ""}
            </div>
            <div class="item-rule-message">${escapeHtml(item.rule)}: ${escapeHtml(item.message)}</div>
          </li>
        `).join("")}
      </ul>
    </div>
    ` : `
    <div class="section">
      <h2 class="section-heading">Merged</h2>
      <div class="empty-state">No fixes merged overnight.</div>
    </div>
    `}
    
    ${data.awaitingApproval.length > 0 ? `
    <div class="section">
      <h2 class="section-heading">Ready for your approval</h2>
      <p class="empty-state" style="margin-bottom: 24px;">These passed the SonarQube quality gate but touch rules a human must sign off. Review and merge, or close.</p>
      <ul class="item-list">
        ${data.awaitingApproval.map(item => `
          <li class="item">
            <div class="item-header">
              <span class="item-location">${escapeHtml(item.file)}:${String(item.line)}</span>
              ${item.prNumber ? `<span class="item-pr-link"><a href="${item.prUrl ?? ""}">#${String(item.prNumber)}</a></span>` : ""}
            </div>
            <div class="item-rule-message">${escapeHtml(item.rule)}: ${escapeHtml(item.message)}</div>
          </li>
        `).join("")}
      </ul>
    </div>
    ` : ""}
    
    <div class="section">
      <h2 class="section-heading">Needs your coffee</h2>
      ${needsCoffee.length > 0 ? `
        <ul class="item-list">
          ${needsCoffee.map(item => `
            <li class="item">
              <div class="item-header">
                <span class="item-location">${escapeHtml(item.file)}:${String(item.line)}</span>
                ${item.prNumber ? `<span class="item-pr-link"><a href="${item.prUrl ?? ""}">#${String(item.prNumber)}</a></span>` : ""}
              </div>
              <div class="item-rule-message">${escapeHtml(item.rule)}: ${escapeHtml(item.message)}</div>
              ${item.reason ? `<div class="item-reason">${escapeHtml(item.reason)}</div>` : ""}
            </li>
          `).join("")}
        </ul>
      ` : `
        <div class="empty-state">Nothing needs you this morning.</div>
      `}
    </div>
    
    <div class="section">
      <h2 class="section-heading">What went wrong</h2>
      ${data.incidents.length > 0 || data.failed.length > 0 ? `
        <ul class="item-list">
          ${data.incidents.map(incident => `
            <li class="item incident-item">
              <div class="item-message">Post-merge failure on PR #${String(incident.prNumber)}</div>
              ${incident.revertPr ? `<div class="item-pr-link"><a href="#">Revert PR #${String(incident.revertPr)}</a></div>` : ""}
            </li>
          `).join("")}
          ${data.failed.map(item => `
            <li class="item incident-item">
              <div class="item-header">
                <span class="item-location">${escapeHtml(item.file)}:${String(item.line)}</span>
                ${item.prNumber ? `<span class="item-pr-link"><a href="${item.prUrl ?? ""}">#${String(item.prNumber)}</a></span>` : ""}
              </div>
              <div class="item-rule-message">${escapeHtml(item.rule)}: ${escapeHtml(item.message)}</div>
              ${item.reason ? `<div class="item-reason">${escapeHtml(item.reason)}</div>` : ""}
            </li>
          `).join("")}
        </ul>
      ` : `
        <div class="empty-state">Nothing broke overnight.</div>
      `}
    </div>
    
    <div class="section cost-section">
      <h2 class="section-heading">Cost</h2>
      <div class="cost-text">${data.budgetUsd > 0 ? `$${data.costUsd.toFixed(2)} of $${data.budgetUsd.toFixed(2)} budget` : `$${data.costUsd.toFixed(2)} spent`}</div>
      ${data.budgetUsd > 0 ? `
      <div class="cost-bar-track">
        <div class="cost-bar-fill"></div>
      </div>
      ` : ""}
      <div class="cost-stats">${String(data.tirionRuns)} Tirion runs; ${data.hours.toFixed(1)} hours run</div>
    </div>
    
    ${editorial.lessons.length > 0 ? `
    <div class="section">
      <h2 class="section-heading">Lessons</h2>
      <ul class="lessons-list">
        ${editorial.lessons.map(lesson => `
          <li>${escapeHtml(lesson)}</li>
        `).join("")}
      </ul>
    </div>
    ` : ""}
    
    <div class="footer">
      Made overnight by Moonlighter. Every change by Tirion, every merge passed SonarQube.
    </div>
  </div>
</body>
</html>`;
}

function renderMd(data: ReportData, editorial: Editorial): string {
  const dateStr = formatDate(new Date(data.startedAt));
  const mergedCount = data.merged.length;
  const needsCoffee = [...data.parked, ...data.failed];
  
  let md = `# The Night Shift Gazette - ${dateStr}\n\n`;
  md += `## ${editorial.headline}\n\n`;
  
  if (data.debtBefore > 0) {
    md += `**Debt fell from ${String(data.debtBefore)} to ${String(data.debtAfter)} minutes.** ${String(mergedCount)} fixes merged.\n\n`;
  } else {
    md += `**${String(mergedCount)} fixes merged**\n\n`;
  }
  
  md += `### Merged\n\n`;
  if (data.merged.length > 0) {
    for (const item of data.merged) {
      const link = item.prNumber ? ` [#${String(item.prNumber)}](${item.prUrl ?? ""})` : "";
      md += `- ${item.file}:${String(item.line)} — ${item.rule}: ${item.message}${link}\n`;
    }
    md += `\n`;
  } else {
    md += `No fixes merged overnight.\n\n`;
  }
  
  if (data.awaitingApproval.length > 0) {
    md += `### Ready for your approval\n\n`;
    md += `These passed the SonarQube quality gate but touch rules a human must sign off. Review and merge, or close.\n\n`;
    for (const item of data.awaitingApproval) {
      const link = item.prNumber ? ` [#${String(item.prNumber)}](${item.prUrl ?? ""})` : "";
      md += `- ${item.file}:${String(item.line)} — ${item.rule}: ${item.message}${link}\n`;
    }
    md += `\n`;
  }
  
  md += `### Needs your coffee\n\n`;
  if (needsCoffee.length > 0) {
    for (const item of needsCoffee) {
      const link = item.prNumber ? ` [#${String(item.prNumber)}](${item.prUrl ?? ""})` : "";
      const reason = item.reason ? ` — ${item.reason}` : "";
      md += `- ${item.file}:${String(item.line)} — ${item.rule}: ${item.message}${link}${reason}\n`;
    }
    md += `\n`;
  } else {
    md += `Nothing needs you this morning.\n\n`;
  }
  
  md += `### What went wrong\n\n`;
  if (data.incidents.length > 0 || data.failed.length > 0) {
    for (const incident of data.incidents) {
      md += `- Post-merge failure on PR #${String(incident.prNumber)}`;
      if (incident.revertPr) {
        md += ` (Revert PR #${String(incident.revertPr)})`;
      }
      md += `\n`;
    }
    for (const item of data.failed) {
      const link = item.prNumber ? ` [#${String(item.prNumber)}](${item.prUrl ?? ""})` : "";
      const reason = item.reason ? ` — ${item.reason}` : "";
      md += `- ${item.file}:${String(item.line)} — ${item.rule}: ${item.message}${link}${reason}\n`;
    }
    md += `\n`;
  } else {
    md += `Nothing broke overnight.\n\n`;
  }
  
  md += `### Cost\n\n`;
  md += `${data.budgetUsd > 0 ? `$${data.costUsd.toFixed(2)} of $${data.budgetUsd.toFixed(2)} budget` : `$${data.costUsd.toFixed(2)} spent`} (${String(data.tirionRuns)} Tirion runs; ${data.hours.toFixed(1)} hours run)\n\n`;
  
  if (editorial.lessons.length > 0) {
    md += `### Lessons\n\n`;
    for (const lesson of editorial.lessons) {
      md += `- ${lesson}\n`;
    }
    md += `\n`;
  }
  
  md += `---\nMade overnight by Moonlighter. Every change by Tirion, every merge passed SonarQube.\n`;
  
  return md;
}
