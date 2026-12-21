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
  failed: Item[];
  incidents: Incident[];
  costUsd: number;
  budgetUsd: number;
  tirionRuns: number;
  heartbeats: number;
  hours: number;
}

/**
 * Loads all data needed for the morning report for a specific night.
 */
export async function loadReportData(
  db: Db,
  nightId: string,
  cfg: { target: { owner: string; repo: string } }
): Promise<ReportData> {
  // Load all data via reportRows
  const { night, items, events: nightEvents } = await reportRows(db, nightId);
  if (!night) {
    throw new Error(`Night ${nightId} not found`);
  }
  
  // Parse events
  let debtBefore = 0;
  let debtAfter = 0;
  let costUsd = 0;
  let budgetUsd = 0;
  let tirionRuns = 0;
  let heartbeats = 0;
  const incidents: Incident[] = [];
  
  for (const event of nightEvents) {
    if (event.kind === "night.started") {
      const data = event.data as { budgetUsd?: number };
      if (data.budgetUsd !== undefined) {
        budgetUsd = data.budgetUsd;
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
  } else if (heartbeats > 0) {
    hours = (heartbeats * 5) / 60;
  }
  
  // Build item lists with PR URLs
  const buildItem = (item: typeof workItems.$inferSelect): Item => ({
    issueKey: item.issueKey,
    rule: item.rule,
    file: item.file,
    line: item.line,
    message: item.message,
    prNumber: item.prNumber,
    prUrl: item.prNumber 
      ? `https://github.com/${cfg.target.owner}/${cfg.target.repo}/pull/${String(item.prNumber)}`
      : null,
    reason: item.parkReason,
    attempts: item.attempts,
  });
  
  const merged = items.filter(i => i.status === "merged").map(buildItem);
  const parked = items.filter(i => i.status === "parked").map(buildItem);
  const failed = items.filter(i => i.status === "failed").map(buildItem);
  
  return {
    nightId,
    startedAt: night.startedAt,
    endedAt: night.endedAt,
    status: night.status,
    debtBefore,
    debtAfter,
    merged,
    parked,
    failed,
    incidents,
    costUsd,
    budgetUsd,
    tirionRuns,
    heartbeats,
    hours,
  };
}
