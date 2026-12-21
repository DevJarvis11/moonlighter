import { eq, desc, or, and, inArray } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { nights, workItems, checkpoints, events } from "./schema.js";
import type { SonarIssue } from "@moonlighter/shared";

export type Db = NodePgDatabase;

export type WorkItem = typeof workItems.$inferSelect;

export interface HistoryRows {
  nights: Array<{ id: string; startedAt: Date; endedAt: Date | null; status: string }>;
  summaries: Array<{ nightId: string; data: unknown }>;
  items: Array<{ issueKey: string; rule: string; file: string; status: string; prNumber: number | null; parkReason: string | null; effortMin: number; nightId: string; updatedAt: Date }>;
}

export async function enqueueIssues(db: Db, nightId: string, issues: SonarIssue[]): Promise<number> {
  if (issues.length === 0) return 0;

  const rows = await db
    .insert(workItems)
    .values(
      issues.map((issue) => ({
        issueKey: issue.key,
        rule: issue.rule,
        file: issue.file,
        line: issue.line,
        message: issue.message,
        effortMin: issue.effortMin,
        nightId,
      }))
    )
    .onConflictDoNothing({ target: workItems.issueKey })
    .returning({ id: workItems.id });

  return rows.length;
}

export async function nextQueued(db: Db): Promise<WorkItem | null> {
  const rows = await db
    .select()
    .from(workItems)
    .where(eq(workItems.status, "queued"))
    .orderBy(workItems.id)
    .limit(1);
  return rows[0] ?? null;
}

export async function inProgress(db: Db): Promise<WorkItem[]> {
  return db.select().from(workItems).where(eq(workItems.status, "in_progress"));
}

export async function updateItem(db: Db, id: number, patch: Partial<WorkItem>): Promise<void> {
  await db
    .update(workItems)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(workItems.id, id));
}

export async function saveCheckpoint(
  db: Db,
  workItemId: number,
  workflowRunId: string,
  checkpoint: unknown,
  meta: { phase: string; superstep: number }
): Promise<void> {
  await db.insert(checkpoints).values({
    workItemId,
    workflowRunId,
    phase: meta.phase,
    superstep: meta.superstep,
    checkpoint,
  });
}

export async function latestCheckpoint(
  db: Db,
  workItemId: number
): Promise<{ workflowRunId: string; checkpoint: unknown } | null> {
  const rows = await db
    .select()
    .from(checkpoints)
    .where(eq(checkpoints.workItemId, workItemId))
    .orderBy(desc(checkpoints.id))
    .limit(1);
  return rows[0] ? { workflowRunId: rows[0].workflowRunId, checkpoint: rows[0].checkpoint } : null;
}

export async function recordEvent(db: Db, e: { nightId: string; workItemId?: number | null; kind: string; data: unknown }): Promise<void> {
  await db.insert(events).values({
    nightId: e.nightId,
    workItemId: e.workItemId ?? null,
    kind: e.kind,
    data: e.data,
  });
}

export async function startNight(db: Db): Promise<string> {
  const now = new Date();
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const hour = String(now.getHours()).padStart(2, "0");
  const minute = String(now.getMinutes()).padStart(2, "0");
  const baseId = `${year}-${month}-${day}-${hour}${minute}`;

  // Try base id first, then with suffixes -2, -3, ... up to 20 tries
  for (let suffix = 0; suffix <= 20; suffix++) {
    const id = suffix === 0 ? baseId : `${baseId}-${String(suffix + 1)}`;
    const rows = await db
      .insert(nights)
      .values({ id, status: "running" })
      .onConflictDoNothing({ target: nights.id })
      .returning({ id: nights.id });
    
    if (rows.length > 0) {
      return id;
    }
  }

  // This should never happen in practice (20 suffixes is plenty)
  throw new Error("Could not create night: too many conflicts");
}

/**
 * Get all known issue keys from work_items table.
 * Used by scout to avoid re-queuing known issues.
 */
export async function knownKeys(db: Db): Promise<Set<string>> {
  const rows = await db
    .select({ issueKey: workItems.issueKey })
    .from(workItems);
  return new Set(rows.map((r) => r.issueKey));
}

/**
 * Get files of items that are still queued or in_progress.
 * Used by scout to avoid queuing a second issue for a file.
 */
export async function activeFiles(db: Db): Promise<Set<string>> {
  const rows = await db
    .select({ file: workItems.file })
    .from(workItems)
    .where(or(eq(workItems.status, "queued"), eq(workItems.status, "in_progress")));
  return new Set(rows.map((r) => r.file));
}

/**
 * Get total spend in USD for a night from tirion.finished and omega.spend events only.
 */
export async function nightSpendUsd(db: Db, nightId: string): Promise<number> {
  const rows = await db
    .select({ data: events.data })
    .from(events)
    .where(and(eq(events.nightId, nightId), inArray(events.kind, ["tirion.finished", "omega.spend"])));
  
  let total = 0;
  for (const row of rows) {
    const data = row.data as Record<string, unknown>;
    const costUsd = data["costUsd"];
    if (typeof costUsd === "number") {
      total += costUsd;
    }
  }
  return total;
}

/**
 * Get a work item by id.
 */
export async function getItem(db: Db, id: number): Promise<WorkItem | null> {
  const rows = await db
    .select()
    .from(workItems)
    .where(eq(workItems.id, id))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Get count of queued items.
 */
export async function countQueued(db: Db): Promise<number> {
  const rows = await db
    .select({ id: workItems.id })
    .from(workItems)
    .where(eq(workItems.status, "queued"));
  return rows.length;
}

/**
 * Finish a night run.
 */
export async function finishNight(db: Db, nightId: string, status: "finished" | "stopped"): Promise<void> {
  await db
    .update(nights)
    .set({ status, endedAt: new Date() })
    .where(eq(nights.id, nightId));
}

/**
 * Get the latest running night.
 */
export async function latestRunningNight(db: Db): Promise<string | null> {
  const rows = await db
    .select({ id: nights.id })
    .from(nights)
    .where(eq(nights.status, "running"))
    .orderBy(desc(nights.startedAt))
    .limit(1);
  return rows[0]?.id ?? null;
}

/**
 * Get all data for the morning report: night record, items processed this night,
 * and events for this night.
 *
 * Items are included if any event this night references their ID,
 * which captures items queued on earlier nights but processed tonight.
 */
export async function reportRows(
  db: Db,
  nightId: string
): Promise<{
  night: typeof nights.$inferSelect | null;
  items: WorkItem[];
  events: (typeof events.$inferSelect)[];
}> {
  // Get night row
  const nightRows = await db.select().from(nights).where(eq(nights.id, nightId));
  const night = nightRows[0] ?? null;

  // Get all events for this night, ordered by id
  const nightEvents = await db
    .select()
    .from(events)
    .where(eq(events.nightId, nightId))
    .orderBy(events.id);

  // Get distinct work_item_ids from events this night
  const workItemIds = new Set<number>();
  for (const event of nightEvents) {
    if (event.workItemId !== null) {
      workItemIds.add(event.workItemId);
    }
  }

  // Get work items by those IDs
  let items: WorkItem[] = [];
  if (workItemIds.size > 0) {
    items = await db
      .select()
      .from(workItems)
      .where(inArray(workItems.id, Array.from(workItemIds)));
  }

  return { night, items, events: nightEvents };
}

/**
 * Get all data for the live dashboard: latest night row, its events ordered by id desc limit 200,
 * work items touched by that night, and for each in_progress item its latest checkpoint's
 * phase, superstep and checkpoint->'completedNodeIds'.
 */
export async function dashboardRows(
  db: Db
): Promise<{
  night: typeof nights.$inferSelect | null;
  items: WorkItem[];
  events: (typeof events.$inferSelect)[];
  checkpoints: Array<{
    workItemId: number;
    phase: string;
    superstep: number;
    completedNodeIds: string[];
  }>;
}> {
  // Get latest night (any status, most recent startedAt)
  const nightRows = await db
    .select()
    .from(nights)
    .orderBy(desc(nights.startedAt))
    .limit(1);

  if (nightRows.length === 0) {
    return { night: null, items: [], events: [], checkpoints: [] };
  }

  const night = nightRows[0];

  // Get events for this night, ordered by id desc, limit 200
  const nightEvents = await db
    .select()
    .from(events)
    .where(eq(events.nightId, night.id))
    .orderBy(desc(events.id))
    .limit(200);

  // Get distinct work_item_ids from events this night
  const workItemIds = new Set<number>();
  for (const event of nightEvents) {
    if (event.workItemId !== null) {
      workItemIds.add(event.workItemId);
    }
  }

  // Get work items by those IDs
  let items: WorkItem[] = [];
  if (workItemIds.size > 0) {
    items = await db
      .select()
      .from(workItems)
      .where(inArray(workItems.id, Array.from(workItemIds)));
  }

  // Get latest checkpoint for each in_progress item
  const inProgressItems = items.filter((item) => item.status === "in_progress");
  const checkpointsData: Array<{
    workItemId: number;
    phase: string;
    superstep: number;
    completedNodeIds: string[];
  }> = [];

  for (const item of inProgressItems) {
    const rows = await db
      .select({
        phase: checkpoints.phase,
        superstep: checkpoints.superstep,
        checkpoint: checkpoints.checkpoint,
      })
      .from(checkpoints)
      .where(eq(checkpoints.workItemId, item.id))
      .orderBy(desc(checkpoints.id))
      .limit(1);

    if (rows.length > 0) {
      const cp = rows[0];
      const checkpoint = cp.checkpoint as Record<string, unknown>;
      const completedNodeIds = Array.isArray(checkpoint["completedNodeIds"])
        ? (checkpoint["completedNodeIds"] as string[])
        : [];
      checkpointsData.push({
        workItemId: item.id,
        phase: cp.phase,
        superstep: cp.superstep,
        completedNodeIds,
      });
    }
  }

  return { night, items, events: nightEvents, checkpoints: checkpointsData };
}

/**
 * Get data for the history page: latest 30 nights, their summaries, and work items.
 */
export async function historyRows(db: Db): Promise<HistoryRows> {
  // Get latest 30 nights by startedAt desc
  const nightRows = await db
    .select({
      id: nights.id,
      startedAt: nights.startedAt,
      endedAt: nights.endedAt,
      status: nights.status,
    })
    .from(nights)
    .orderBy(desc(nights.startedAt))
    .limit(30);

  // Get night.finished events for those nights
  const nightIds = nightRows.map((n) => n.id);
  const summaryRows: Array<{ nightId: string; data: unknown }> = [];
  
  if (nightIds.length > 0) {
    const finishedEvents = await db
      .select({
        nightId: events.nightId,
        data: events.data,
      })
      .from(events)
      .where(and(eq(events.kind, "night.finished"), inArray(events.nightId, nightIds)));
    
    for (const e of finishedEvents) {
      summaryRows.push({ nightId: e.nightId, data: e.data });
    }
  }

  // Get work items (at most 200, by updatedAt desc)
  const itemRows = await db
    .select({
      issueKey: workItems.issueKey,
      rule: workItems.rule,
      file: workItems.file,
      status: workItems.status,
      prNumber: workItems.prNumber,
      parkReason: workItems.parkReason,
      effortMin: workItems.effortMin,
      nightId: workItems.nightId,
      updatedAt: workItems.updatedAt,
    })
    .from(workItems)
    .orderBy(desc(workItems.updatedAt))
    .limit(200);

  return {
    nights: nightRows,
    summaries: summaryRows,
    items: itemRows,
  };
}
