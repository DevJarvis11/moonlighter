import { pgTable, serial, text, integer, jsonb, timestamp, pgEnum } from "drizzle-orm/pg-core";

export const nightStatusEnum = pgEnum("night_status", ["running", "stopped", "finished"]);
export const workItemStatusEnum = pgEnum("work_item_status", ["queued", "in_progress", "merged", "parked", "failed"]);

export const nights = pgTable("nights", {
  id: text("id").primaryKey(),
  startedAt: timestamp("started_at").notNull().defaultNow(),
  endedAt: timestamp("ended_at"),
  status: nightStatusEnum("status").notNull().default("running"),
});

export const workItems = pgTable("work_items", {
  id: serial("id").primaryKey(),
  issueKey: text("issue_key").notNull().unique(),
  rule: text("rule").notNull(),
  file: text("file").notNull(),
  line: integer("line").notNull(),
  message: text("message").notNull(),
  effortMin: integer("effort_min").notNull(),
  status: workItemStatusEnum("status").notNull().default("queued"),
  attempts: integer("attempts").notNull().default(0),
  branch: text("branch"),
  prNumber: integer("pr_number"),
  parkReason: text("park_reason"),
  lastFeedback: text("last_feedback"),
  nightId: text("night_id").notNull().references(() => nights.id),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const checkpoints = pgTable("checkpoints", {
  id: serial("id").primaryKey(),
  workItemId: integer("work_item_id").notNull().references(() => workItems.id),
  workflowRunId: text("workflow_run_id").notNull(),
  phase: text("phase").notNull(),
  superstep: integer("superstep").notNull(),
  checkpoint: jsonb("checkpoint").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const events = pgTable("events", {
  id: serial("id").primaryKey(),
  nightId: text("night_id").notNull(),
  workItemId: integer("work_item_id"),
  kind: text("kind").notNull(),
  data: jsonb("data").notNull(),
  at: timestamp("at").notNull().defaultNow(),
});
