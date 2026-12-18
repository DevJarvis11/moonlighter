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
} from "./queries.js";
import type { SonarIssue } from "@moonlighter/shared";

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
});

import { eq } from "drizzle-orm";
import { workItems } from "./schema.js";
