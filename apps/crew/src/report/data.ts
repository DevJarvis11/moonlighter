import type { Db } from "@moonlighter/db";
import { reportRows, workItems } from "@moonlighter/db";

export interface Item {
  issueKey: string;
  rule: string;
  file: string;
  line: number;
  message: string;
  prNumber: number | null;
  prUrl: string | null;
  reason: string | null;
  attempts: number;
}

export interface Incident {
  issueKey: string;
  prNumber: number;
  revertPr: number | null;
}

export interface ReportData {
  nightId: string;
  startedAt: Date;
  endedAt: Date | null;
  status: string;
  debtBefore: number;
  debtAfter: number;
  merged: Item[];
  parked: Item[];
  awaitingApproval: Item[];
  failed: Item[];
  incidents: Incident[];
  costUsd: number;
  budgetUsd: number;
  tirionRuns: number;
  heartbeats: number;
  hours: number;
}

/**
 * Input rows from the database for building report data.
 */
export interface ReportRows {
  night: {
    id: string;
    startedAt: Date;
    endedAt: Date | null;
    status: string;
  } | null;
  items: Array<typeof workItems.$inferSelect>;
  events: Array<{ kind: string; data: unknown; workItemId?: number | null }>;
}

/**
 * Config subset needed for building report data.
 */
export interface ReportConfig {
  target: { owner: string; repo: string };
}

/**
 * Pure function to build report data from in-memory rows.
 * Extracts all mapping logic for testability without database.
 */
export function buildReportData(
  rows: ReportRows,
  cfg: ReportConfig
): ReportData {
  const { night, items, events: nightEvents } = rows;
  if (!night) {
    throw new Error(`Night not found`);
  }
  
  // Parse events
  let debtBefore = 0;
  let debtAfter = 0;
  let costUsd = 0;
  let budgetUsd = 0;
  let tirionRuns = 0;
  let heartbeats = 0;
  let hoursFromContinued = 0;
  const incidents: Incident[] = [];
  
  for (const event of nightEvents) {
    if (event.kind === "night.started") {
      const data = event.data as { budgetUsd?: number };
      if (data.budgetUsd !== undefined) {
        budgetUsd = data.budgetUsd;
      }
    } else if (event.kind === "night.continued") {
      const data = event.data as { budgetUsd?: number; hours?: number };
      if (data.budgetUsd !== undefined) {
        budgetUsd = data.budgetUsd;
      }
      if (data.hours !== undefined) {
        hoursFromContinued = data.hours;
      }
    } else if (event.kind === "night.finished") {
      const data = event.data as { debtBefore?: number; debtAfter?: number };
      debtBefore = data.debtBefore ?? 0;
      debtAfter = data.debtAfter ?? 0;
    } else if (event.kind === "tirion.finished") {
      tirionRuns++;
      const data = event.data as { costUsd?: number };
      if (data.costUsd !== undefined) {
        costUsd += data.costUsd;
      }
    } else if (event.kind === "omega.spend") {
      const data = event.data as { costUsd?: number };
      if (data.costUsd !== undefined) {
        costUsd += data.costUsd;
      }
    } else if (event.kind === "incident.post_merge_failed") {
      const data = event.data as { issueKey?: string; prNumber?: number; revertPr?: number };
      if (data.issueKey && data.prNumber) {
        incidents.push({
          issueKey: data.issueKey,
          prNumber: data.prNumber,
          revertPr: data.revertPr ?? null,
        });
      }
    } else if (event.kind === "heartbeat") {
      heartbeats++;
    }
  }
  
  // Calculate hours from start/end or heartbeat count (approx 5 min per heartbeat)
  let hours = 0;
  if (night.endedAt !== null) {
    hours = (night.endedAt.getTime() - night.startedAt.getTime()) / (1000 * 60 * 60);
  } else if (hoursFromContinued > 0) {
    hours = hoursFromContinued;
  } else if (heartbeats > 0) {
    hours = (heartbeats * 5) / 60;
  }
  
  // Build item lists by outcome events (not current work_items.status)
  // For each item, find its LAST outcome event (item.merged/parked/failed/requeued)
  // and classify it accordingly for this night's report.
  const outcomeKinds = ["item.merged", "item.parked", "item.failed", "item.requeued"];
  
  // Map from workItemId to the final outcome for this night
  const itemOutcomes = new Map<number, { kind: string; data: unknown }>();
  
  for (const event of nightEvents) {
    if (outcomeKinds.includes(event.kind) && event.workItemId) {
      // Later events overwrite earlier ones (we want the LAST outcome)
      itemOutcomes.set(event.workItemId, { kind: event.kind, data: event.data });
    }
  }
  
  // Build item with PR URL and reason from outcome event or fallback to item data
  const buildItem = (item: typeof workItems.$inferSelect, outcomeKind: string, outcomeData: unknown): Item => {
    let reason: string | null = item.parkReason;
    
    // Extract reason from outcome event data if present
    if (outcomeData && typeof outcomeData === "object") {
      const data = outcomeData as { reason?: string; feedback?: string };
      if (outcomeKind === "item.parked" && data.reason) {
        reason = data.reason;
      } else if (outcomeKind === "item.failed" && data.reason) {
        reason = data.reason;
      } else if (outcomeKind === "item.requeued" && data.feedback) {
        reason = data.feedback;
      }
    }
    
    return {
      issueKey: item.issueKey,
      rule: item.rule,
      file: item.file,
      line: item.line,
      message: item.message,
      prNumber: item.prNumber,
      prUrl: item.prNumber 
        ? `https://github.com/${cfg.target.owner}/${cfg.target.repo}/pull/${String(item.prNumber)}`
        : null,
      reason,
      attempts: item.attempts,
    };
  };
  
  // Classify items by their last outcome this night
  const merged: Item[] = [];
  const parked: Item[] = [];
  const awaitingApproval: Item[] = [];
  const failed: Item[] = [];
  
  for (const item of items) {
    const outcome = itemOutcomes.get(item.id);
    if (!outcome) {
      // Items without outcome events this night are not listed
      continue;
    }
    
    if (outcome.kind === "item.merged") {
      merged.push(buildItem(item, outcome.kind, outcome.data));
    } else if (outcome.kind === "item.parked") {
      const builtItem = buildItem(item, outcome.kind, outcome.data);
      // Split awaiting approval items
      if (builtItem.reason && builtItem.reason.startsWith("awaiting approval")) {
        awaitingApproval.push(builtItem);
      } else {
        parked.push(builtItem);
      }
    } else if (outcome.kind === "item.failed") {
      failed.push(buildItem(item, outcome.kind, outcome.data));
    }
    // item.requeued items are not shown in the report
  }
  
  return {
    nightId: night.id,
    startedAt: night.startedAt,
    endedAt: night.endedAt,
    status: night.status,
    debtBefore,
    debtAfter,
    merged,
    parked,
    awaitingApproval,
    failed,
    incidents,
    costUsd,
    budgetUsd,
    tirionRuns,
    heartbeats,
    hours,
  };
}

/**
 * Loads all data needed for the morning report for a specific night.
 * Thin wrapper that calls reportRows then buildReportData.
 */
export async function loadReportData(
  db: Db,
  nightId: string,
  cfg: ReportConfig
): Promise<ReportData> {
  const rows = await reportRows(db, nightId);
  return buildReportData({ ...rows, night: rows.night ? { ...rows.night, id: nightId } : null }, cfg);
}
