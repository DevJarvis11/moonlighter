import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { createDb, migrate } from "./client.js";
import {
  enqueueIssues,
  nextQueued,
  inProgress,
  updateItem,
  saveCheckpoint,
  latestCheckpoint,
  startNight,
  knownKeys,
  activeFiles,
  nightSpendUsd,
  recordEvent,
  reportRows,
  historyRows,
} from "./queries.js";
import type { SonarIssue } from "@moonlighter/shared";
import { eq } from "drizzle-orm";
import { workItems, nights } from "./schema.js";

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgres://moonlighter:moonlighter@localhost:54329/moonlighter_test";

describe("db queries", () => {
  let db: ReturnType<typeof createDb>["db"];
  let pool: ReturnType<typeof createDb>["pool"];

  beforeAll(async () => {
    const setup = createDb(TEST_DATABASE_URL);
    db = setup.db;
    pool = setup.pool;
    await migrate(db);
  });

  beforeEach(async () => {
    await db.execute(
      `TRUNCATE nights, work_items, checkpoints, events RESTART IDENTITY CASCADE`
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  describe("enqueueIssues", () => {
    it("is idempotent", async () => {
      const nightId = await startNight(db);
      const issues: SonarIssue[] = [
        {
          key: "ISSUE-1",
          rule: "python:S4790",
          component: "foo",
          file: "src/main.py",
          line: 42,
          message: "Use secure hash",
          effortMin: 5,
          severity: "MAJOR",
        },
        {
          key: "ISSUE-2",
          rule: "python:S1763",
          component: "foo",
          file: "src/util.py",
          line: 10,
          message: "Remove unreachable",
          effortMin: 2,
          severity: "MINOR",
        },
      ];

      const first = await enqueueIssues(db, nightId, issues);
      expect(first).toBe(2);

      const second = await enqueueIssues(db, nightId, issues);
      expect(second).toBe(0);
    });
  });

  describe("latestCheckpoint", () => {
    it("returns the newest", async () => {
      const nightId = await startNight(db);
      await enqueueIssues(db, nightId, [
        {
          key: "ISSUE-1",
          rule: "python:S4790",
          component: "foo",
          file: "src/main.py",
          line: 42,
          message: "Use secure hash",
          effortMin: 5,
          severity: "MAJOR",
        },
      ]);

      const item = await nextQueued(db);
      expect(item).not.toBeNull();
      if (!item) throw new Error("expected item");

      await saveCheckpoint(db, item.id, "run-1", { state: "a" }, { phase: "fix-issue", superstep: 1 });
      await saveCheckpoint(db, item.id, "run-1", { state: "b" }, { phase: "fix-issue", superstep: 2 });

      const latest = await latestCheckpoint(db, item.id);
      expect(latest).not.toBeNull();
      if (!latest) throw new Error("expected latest");
      expect(latest.checkpoint).toEqual({ state: "b" });
    });
  });

  describe("nextQueued", () => {
    it("skips non-queued", async () => {
      const nightId = await startNight(db);
      await enqueueIssues(db, nightId, [
        {
          key: "ISSUE-1",
          rule: "python:S4790",
          component: "foo",
          file: "src/main.py",
          line: 42,
          message: "Use secure hash",
          effortMin: 5,
          severity: "MAJOR",
        },
      ]);

      const item = await nextQueued(db);
      expect(item).not.toBeNull();
      if (!item) throw new Error("expected item");
      expect(item.issueKey).toBe("ISSUE-1");

      await updateItem(db, item.id, { status: "in_progress" });

      const next = await nextQueued(db);
      expect(next).toBeNull();
    });
  });

  describe("startNight", () => {
    it("inserts a night with running status", async () => {
      const id = await startNight(db);
      expect(id).toMatch(/^\d{4}-\d{2}-\d{2}-\d{4}$/);
    });

    it("two nights started in the same minute get distinct ids", async () => {
      const id1 = await startNight(db);
      const id2 = await startNight(db);
      expect(id2).toBe(`${id1}-2`);
      expect(id2).toMatch(/^\d{4}-\d{2}-\d{2}-\d{4}-2$/);
    });
  });

  describe("inProgress", () => {
    it("returns items with in_progress status", async () => {
      const nightId = await startNight(db);
      await enqueueIssues(db, nightId, [
        {
          key: "ISSUE-1",
          rule: "python:S4790",
          component: "foo",
          file: "src/main.py",
          line: 42,
          message: "Use secure hash",
          effortMin: 5,
          severity: "MAJOR",
        },
      ]);

      let items = await inProgress(db);
      expect(items).toHaveLength(0);

      const item = await nextQueued(db);
      expect(item).not.toBeNull();
      if (!item) throw new Error("expected item");
      await updateItem(db, item.id, { status: "in_progress" });

      items = await inProgress(db);
      expect(items).toHaveLength(1);
      expect(items[0].issueKey).toBe("ISSUE-1");
    });
  });

  describe("updateItem", () => {
    it("always sets updatedAt", async () => {
      const nightId = await startNight(db);
      await enqueueIssues(db, nightId, [
        {
          key: "ISSUE-1",
          rule: "python:S4790",
          component: "foo",
          file: "src/main.py",
          line: 42,
          message: "Use secure hash",
          effortMin: 5,
          severity: "MAJOR",
        },
      ]);

      const item = await nextQueued(db);
      expect(item).not.toBeNull();
      if (!item) throw new Error("expected item");
      const originalUpdatedAt = item.updatedAt;

      // Small delay to ensure timestamp difference
      await new Promise((r) => setTimeout(r, 10));

      await updateItem(db, item.id, { status: "in_progress" });

      const updated = await db.select().from(workItems).where(eq(workItems.id, item.id));
      expect(updated[0].updatedAt.getTime()).toBeGreaterThan(originalUpdatedAt.getTime());
    });
  });

  describe("nightSpendUsd", () => {
    it("sums only tirion.finished and omega.spend costs", async () => {
      const nightId = await startNight(db);
      
      // Record events with different kinds and costs
      await recordEvent(db, { nightId, kind: "tirion.finished", data: { costUsd: 0.5 } });
      await recordEvent(db, { nightId, kind: "omega.spend", data: { costUsd: 0.25 } });
      await recordEvent(db, { nightId, kind: "heartbeat", data: { costUsd: 9 } });
      await recordEvent(db, { nightId, kind: "night.finished", data: { costUsd: 9 } });
      
      const total = await nightSpendUsd(db, nightId);
      expect(total).toBe(0.75);
    });
  });

  describe("knownKeys", () => {
    it("returns all issue keys from work_items", async () => {
      const nightId = await startNight(db);
      await enqueueIssues(db, nightId, [
        {
          key: "ISSUE-1",
          rule: "python:S4790",
          component: "foo",
          file: "src/main.py",
          line: 42,
          message: "Use secure hash",
          effortMin: 5,
          severity: "MAJOR",
        },
        {
          key: "ISSUE-2",
          rule: "python:S1763",
          component: "foo",
          file: "src/util.py",
          line: 10,
          message: "Remove unreachable",
          effortMin: 2,
          severity: "MINOR",
        },
      ]);

      const keys = await knownKeys(db);
      expect(keys).toBeInstanceOf(Set);
      expect(keys.has("ISSUE-1")).toBe(true);
      expect(keys.has("ISSUE-2")).toBe(true);
      expect(keys.has("ISSUE-3")).toBe(false);
    });
  });

  describe("activeFiles", () => {
    it("returns files of queued or in_progress items", async () => {
      const nightId = await startNight(db);
      await enqueueIssues(db, nightId, [
        {
          key: "ISSUE-1",
          rule: "python:S4790",
          component: "foo",
          file: "src/main.py",
          line: 42,
          message: "Use secure hash",
          effortMin: 5,
          severity: "MAJOR",
        },
        {
          key: "ISSUE-2",
          rule: "python:S1763",
          component: "foo",
          file: "src/util.py",
          line: 10,
          message: "Remove unreachable",
          effortMin: 2,
          severity: "MINOR",
        },
        {
          key: "ISSUE-3",
          rule: "python:S5863",
          component: "foo",
          file: "src/helper.py",
          line: 5,
          message: "Use of dict key in dict",
          effortMin: 3,
          severity: "MAJOR",
        },
      ]);

      // ISSUE-1: queued
      // ISSUE-2: select by key and mark in_progress
      const [item2] = await db.select().from(workItems).where(eq(workItems.issueKey, "ISSUE-2"));
      await updateItem(db, item2.id, { status: "in_progress" });

      // ISSUE-3: mark as merged (not active)
      const [item3] = await db.select().from(workItems).where(eq(workItems.issueKey, "ISSUE-3"));
      await updateItem(db, item3.id, { status: "merged" });

      const files = await activeFiles(db);
      expect(files).toBeInstanceOf(Set);
      expect(files.has("src/main.py")).toBe(true); // queued
      expect(files.has("src/util.py")).toBe(true); // in_progress
      expect(files.has("src/helper.py")).toBe(false); // merged
    });
  });

  describe("reportRows", () => {
    it("includes items processed tonight that were queued on an earlier night", async () => {
      // Start night 1 and enqueue an issue
      const nightId1 = await startNight(db);
      await enqueueIssues(db, nightId1, [
        {
          key: "ISSUE-QUEUED-EARLIER",
          rule: "python:S4790",
          component: "foo",
          file: "src/main.py",
          line: 42,
          message: "Use secure hash",
          effortMin: 5,
          severity: "MAJOR",
        },
      ]);

      // Start night 2
      const nightId2 = await startNight(db);

      // Take the queued item from night 1 and process it in night 2
      const item = await nextQueued(db);
      expect(item).not.toBeNull();
      if (!item) throw new Error("expected item");

      // Record an event linking the item to night 2
      await recordEvent(db, {
        nightId: nightId2,
        workItemId: item.id,
        kind: "item.started",
        data: {},
      });

      // Mark as merged
      await updateItem(db, item.id, { status: "merged" });
      await recordEvent(db, {
        nightId: nightId2,
        workItemId: item.id,
        kind: "item.merged",
        data: { prNumber: 123 },
      });

      // Query reportRows for night 2
      const result = await reportRows(db, nightId2);

      // Should include the item queued on night 1
      expect(result.items).toHaveLength(1);
      expect(result.items[0].issueKey).toBe("ISSUE-QUEUED-EARLIER");
      expect(result.items[0].nightId).toBe(nightId1); // nightId is still night 1 (when queued)
      expect(result.night).not.toBeNull();
      expect(result.night?.id).toBe(nightId2);
    });
  });

  describe("historyRows", () => {
    it("returns nights, summaries, and items in correct shape", async () => {
      // Create two nights
      const nightId1 = await startNight(db);
      const nightId2 = await startNight(db);
      
      // Create items for both nights
      await enqueueIssues(db, nightId1, [
        {
          key: "ISSUE-1",
          rule: "python:S4790",
          component: "foo",
          file: "src/main.py",
          line: 42,
          message: "Use secure hash",
          effortMin: 5,
          severity: "MAJOR",
        },
      ]);
      
      await enqueueIssues(db, nightId2, [
        {
          key: "ISSUE-2",
          rule: "python:S1763",
          component: "foo",
          file: "src/util.py",
          line: 10,
          message: "Remove unreachable",
          effortMin: 2,
          severity: "MINOR",
        },
      ]);
      
      // Finish night 1
      await recordEvent(db, {
        nightId: nightId1,
        kind: "night.finished",
        data: { merged: 1, parked: 0, failed: 0, costUsd: 0.5, debtBefore: 100, debtAfter: 95 },
      });
      await db
        .update(nights)
        .set({ status: "finished", endedAt: new Date() })
        .where(eq(nights.id, nightId1));
      
      // Get history rows
      const history = await historyRows(db);
      
      // Check shape
      expect(history.nights.length).toBeGreaterThanOrEqual(2);
      expect(history.nights[0].id).toBe(nightId2); // newest first
      expect(history.nights[1].id).toBe(nightId1);
      
      expect(history.summaries.length).toBe(1);
      expect(history.summaries[0].nightId).toBe(nightId1);
      
      expect(history.items.length).toBeGreaterThanOrEqual(2);
    });
  });
});
