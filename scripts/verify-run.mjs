#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { URL, pathToFileURL } from "node:url";

// ============================================================================
// PURE FUNCTIONS (exported for testing)
// ============================================================================

/**
 * Parse a time value from a log line. Accepts ISO-8601 strings or epoch milliseconds.
 * @param {string|number} time - The time value to parse
 * @returns {number} - Epoch milliseconds
 */
export function parseTime(time) {
  if (typeof time === "number") {
    return time;
  }
  if (typeof time === "string") {
    const parsed = Date.parse(time);
    if (!isNaN(parsed)) {
      return parsed;
    }
  }
  throw new Error(`Invalid time value: ${time}`);
}

/**
 * Parse a JSONL file content into structured data.
 * @param {string} content - The file content
 * @returns {{ lines: Array, malformed: number, nightIds: Set, heartbeats: Array, events: Object }}
 */
export function parseLines(content) {
  const lines = [];
  const rawLines = content.trim().split("\n");
  let malformed = 0;
  const nightIds = new Set();
  const heartbeats = [];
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
  const ignoredEvents = new Set(Object.keys(events));

  for (const rawLine of rawLines) {
    if (!rawLine.trim()) {
      malformed++;
      continue;
    }
    try {
      const parsed = JSON.parse(rawLine);
      
      // Parse time
      if (parsed.time !== undefined) {
        parsed._parsedTime = parseTime(parsed.time);
      }
      
      lines.push(parsed);
      
      // Track nightId
      if (parsed.nightId) {
        nightIds.add(parsed.nightId);
      }
      
      // Track heartbeats
      if (parsed.msg === "heartbeat") {
        heartbeats.push(parsed);
      }
      
      // Track events
      if (parsed.event && ignoredEvents.has(parsed.event)) {
        events[parsed.event]++;
      }
    } catch {
      malformed++;
    }
  }

  return { lines, malformed, nightIds, heartbeats, events };
}

/**
 * Compute the span and largest gap between consecutive log lines.
 * @param {Array<{_parsedTime?: number}>} lines - Parsed log lines
 * @returns {{ first?: string, last?: string, span?: { hours: number, minutes: number, ms: number }, largestGap?: { gapMs: number, gapMin: number, start?: Date, end?: Date } }}
 */
export function computeSpansAndGaps(lines) {
  if (lines.length === 0) {
    return {};
  }

  const validLines = lines.filter(l => l._parsedTime !== undefined);
  if (validLines.length === 0) {
    return {};
  }

  const sortedLines = [...validLines].sort((a, b) => a._parsedTime - b._parsedTime);
  
  const firstTime = sortedLines[0]._parsedTime;
  const lastTime = sortedLines[sortedLines.length - 1]._parsedTime;
  
  const first = new Date(firstTime).toISOString();
  const last = new Date(lastTime).toISOString();
  
  const totalMs = lastTime - firstTime;
  const hours = Math.floor(totalMs / (1000 * 60 * 60));
  const minutes = Math.floor((totalMs % (1000 * 60 * 60)) / (1000 * 60));
  
  const span = { hours, minutes, ms: totalMs };

  // Compute largest gap
  let largestGapMs = 0;
  let largestGapStart = null;
  let largestGapEnd = null;

  for (let i = 1; i < sortedLines.length; i++) {
    const gapMs = sortedLines[i]._parsedTime - sortedLines[i - 1]._parsedTime;
    if (gapMs > largestGapMs) {
      largestGapMs = gapMs;
      largestGapStart = new Date(sortedLines[i - 1]._parsedTime);
      largestGapEnd = new Date(sortedLines[i]._parsedTime);
    }
  }

  const largestGap = {
    gapMs: largestGapMs,
    gapMin: Math.round(largestGapMs / (1000 * 60)),
    start: largestGapStart,
    end: largestGapEnd,
  };

  return { first, last, span, largestGap };
}

/**
 * Extract heartbeat data (costUsd, merged, parked) from heartbeat payload.
 * @param {Object} heartbeat - A heartbeat log entry
 * @returns {{ costUsd?: number, merged?: number, parked?: number }}
 */
export function extractHeartbeatData(heartbeat) {
  const data = heartbeat.data || heartbeat;
  return {
    costUsd: data.costUsd,
    merged: data.merged,
    parked: data.parked,
  };
}

/**
 * Evaluate checks based on parsed log data.
 * @param {Object} params - Parsed and computed data
 * @returns {Array<{ name: string, passed: boolean, reason: string, skipped?: boolean }>}
 */
export function evaluateChecks(params) {
  const { span, largestGap, events, nightIds } = params;
  const checks = [];

  // SPAN: span >= 6h
  const spanHours = span ? span.hours + span.minutes / 60 : 0;
  if (spanHours >= 6) {
    checks.push({
      name: "SPAN",
      passed: true,
      reason: `${span.hours}h ${span.minutes}m (>= 6h)`,
    });
  } else {
    checks.push({
      name: "SPAN",
      passed: false,
      reason: `${span?.hours || 0}h ${span?.minutes || 0}m (< 6h)`,
    });
  }

  // CONTINUOUS: largest gap <= 15 minutes
  if (largestGap && largestGap.gapMin <= 15) {
    checks.push({
      name: "CONTINUOUS",
      passed: true,
      reason: `largest gap ${largestGap.gapMin}m (<= 15m)`,
    });
  } else {
    checks.push({
      name: "CONTINUOUS",
      passed: false,
      reason: `largest gap ${largestGap?.gapMin || "?"}m (> 15m)`,
    });
  }

  // STARTED: at least one night.started or night.continued
  const hasStarted = events["night.started"] > 0 || events["night.continued"] > 0;
  if (hasStarted) {
    checks.push({
      name: "STARTED",
      passed: true,
      reason: `${events["night.started"]} started, ${events["night.continued"]} continued`,
    });
  } else {
    checks.push({
      name: "STARTED",
      passed: false,
      reason: "no night.started or night.continued events",
    });
  }

  // SINGLE_NIGHT: exactly one distinct nightId (skip if no nightId)
  if (nightIds.size === 0) {
    checks.push({
      name: "SINGLE_NIGHT",
      passed: false,
      skipped: true,
      reason: "no nightId in log",
    });
  } else if (nightIds.size === 1) {
    checks.push({
      name: "SINGLE_NIGHT",
      passed: true,
      reason: `one nightId: ${[...nightIds][0]}`,
    });
  } else {
    checks.push({
      name: "SINGLE_NIGHT",
      passed: false,
      reason: `${nightIds.size} nightIds: ${[...nightIds].join(", ")}`,
    });
  }

  return checks;
}

/**
 * Format a report from parsed log data.
 * @param {Object} params - Parsed and computed data
 * @returns {string} - The formatted report
 */
export function formatReport(params) {
  const {
    lines,
    malformed,
    nightIds,
    heartbeats,
    events,
    first,
    last,
    span,
    largestGap,
    checks,
  } = params;

  const linesArr = [];
  
  linesArr.push("=== NIGHT RUN REPORT ===\n");
  
  // Night IDs
  linesArr.push("Night IDs:");
  if (nightIds.size > 0) {
    for (const id of nightIds) {
      linesArr.push(`  - ${id}`);
    }
  } else {
    linesArr.push("  (none)");
  }
  linesArr.push("");
  
  // Timestamps and span
  linesArr.push("Time span:");
  if (first && last && span) {
    linesArr.push(`  First: ${first}`);
    linesArr.push(`  Last:  ${last}`);
    linesArr.push(`  Duration: ${span.hours}h ${span.minutes}m`);
  } else {
    linesArr.push("  (no valid timestamps)");
  }
  linesArr.push("");
  
  // Line counts
  linesArr.push("Line counts:");
  linesArr.push(`  Total lines: ${lines.length}`);
  linesArr.push(`  Heartbeats: ${heartbeats.length}`);
  linesArr.push(`  Malformed: ${malformed}`);
  linesArr.push("");
  
  // Largest gap
  linesArr.push("Largest gap:");
  if (largestGap && largestGap.start && largestGap.end) {
    linesArr.push(`  ${largestGap.gapMin} minutes`);
    linesArr.push(`  From: ${largestGap.start.toISOString()}`);
    linesArr.push(`  To:   ${largestGap.end.toISOString()}`);
  } else {
    linesArr.push("  (no gaps)");
  }
  linesArr.push("");
  
  // Event counts
  linesArr.push("Event counts:");
  for (const [event, count] of Object.entries(events)) {
    linesArr.push(`  ${event}: ${count}`);
  }
  linesArr.push("");
  
  // Last heartbeat data
  linesArr.push("Last heartbeat:");
  if (heartbeats.length > 0) {
    const lastHb = heartbeats[heartbeats.length - 1];
    const hbData = extractHeartbeatData(lastHb);
    linesArr.push(`  costUsd: ${hbData.costUsd ?? "?"}`);
    linesArr.push(`  merged:  ${hbData.merged ?? "?"}`);
    linesArr.push(`  parked:  ${hbData.parked ?? "?"}`);
  } else {
    linesArr.push("  (no heartbeats)");
  }
  linesArr.push("");
  
  // Checks
  linesArr.push("Checks:");
  for (const check of checks) {
    const status = check.skipped ? "SKIP" : check.passed ? "PASS" : "FAIL";
    linesArr.push(`  [${status}] ${check.name}: ${check.reason}`);
  }
  linesArr.push("");
  
  return linesArr.join("\n");
}

/**
 * Fetch PRs from GitHub API within a time range.
 * @param {string} repo - Repository in "owner/name" format
 * @param {number} startTime - Start timestamp in ms
 * @param {number} endTime - End timestamp in ms
 * @returns {Promise<Array<{number: number, title: string, created_at: string, merged_at: ?string}>>}
 */
export async function fetchPRs(repo, startTime, endTime) {
  const url = `https://api.github.com/repos/${repo}/pulls?state=all&per_page=100`;
  const headers = { "Accept": "application/vnd.github+json" };
  
  if (process.env.GH_TOKEN) {
    headers["Authorization"] = `Bearer ${process.env.GH_TOKEN}`;
  }
  
  try {
    const response = await fetch(url, { headers });
    if (!response.ok) {
      throw new Error(`GitHub API error: ${response.status} ${response.statusText}`);
    }
    
    const prs = await response.json();
    const startTimeISO = new Date(startTime).toISOString();
    const endTimeISO = new Date(endTime).toISOString();
    
    return prs.filter(pr => {
      return pr.created_at >= startTimeISO && pr.created_at <= endTimeISO;
    }).map(pr => ({
      number: pr.number,
      title: pr.title,
      created_at: pr.created_at,
      merged_at: pr.merged_at,
    }));
  } catch (error) {
    throw new Error(`Failed to fetch PRs: ${error.message}`);
  }
}

// ============================================================================
// CLI (runs when executed directly)
// ============================================================================

async function main() {
  const args = process.argv.slice(2);
  
  if (args.length === 0) {
    console.error("Usage: verify-run <logfile.jsonl> [--repo owner/name]");
    process.exit(1);
  }
  
  const logFile = args[0];
  let repo = null;
  
  for (let i = 1; i < args.length; i++) {
    if (args[i] === "--repo" && i + 1 < args.length) {
      repo = args[i + 1];
      i++;
    }
  }
  
  // Read and parse log file
  let content;
  try {
    content = await readFile(logFile, "utf-8");
  } catch (error) {
    console.error(`Error reading ${logFile}: ${error.message}`);
    process.exit(1);
  }
  
  const { lines, malformed, nightIds, heartbeats, events } = parseLines(content);
  const { first, last, span, largestGap } = computeSpansAndGaps(lines);
  
  // Sort heartbeats by time for last heartbeat extraction
  const sortedHeartbeats = heartbeats
    .filter(h => h._parsedTime !== undefined)
    .sort((a, b) => a._parsedTime - b._parsedTime);
  
  const checks = evaluateChecks({ span, largestGap, events, nightIds });
  
  // Format and print report
  const report = formatReport({
    lines,
    malformed,
    nightIds,
    heartbeats: sortedHeartbeats,
    events,
    first,
    last,
    span,
    largestGap,
    checks,
  });
  
  console.log(report);
  
  // Fetch PRs if repo is specified
  if (repo && first && last) {
    console.log("PRs created during run:");
    try {
      const startTime = new Date(first).getTime();
      const endTime = new Date(last).getTime();
      const prs = await fetchPRs(repo, startTime, endTime);
      if (prs.length === 0) {
        console.log("  (no PRs found)");
      } else {
        for (const pr of prs) {
          const merged = pr.merged_at ? `merged at ${pr.merged_at}` : "not merged";
          console.log(`  #${pr.number}: "${pr.title}" (created ${pr.created_at}, ${merged})`);
        }
      }
    } catch (error) {
      console.log(`  Warning: ${error.message}`);
    }
    console.log("");
  }
  
  // Exit code: 0 if SPAN, CONTINUOUS and STARTED pass
  const mustPass = ["SPAN", "CONTINUOUS", "STARTED"];
  const allPassed = checks
    .filter(c => mustPass.includes(c.name))
    .every(c => c.passed);
  
  process.exit(allPassed ? 0 : 1);
}

// Run CLI only when executed directly
const isMain = import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch(error => {
    console.error("Fatal error:", error);
    process.exit(1);
  });
}
