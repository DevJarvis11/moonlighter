import { eq, desc, or, and, inArray } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { nights, workItems, checkpoints, events } from "./schema.js";
import type { SonarIssue } from "@moonlighter/shared";

export type Db = NodePgDatabase;

export type WorkItem = typeof workItems.$inferSelect;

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
