CREATE TYPE "public"."night_status" AS ENUM('running', 'stopped', 'finished');--> statement-breakpoint
CREATE TYPE "public"."work_item_status" AS ENUM('queued', 'in_progress', 'merged', 'parked', 'failed');--> statement-breakpoint
CREATE TABLE "checkpoints" (
	"id" serial PRIMARY KEY NOT NULL,
	"work_item_id" integer NOT NULL,
	"workflow_run_id" text NOT NULL,
	"phase" text NOT NULL,
	"superstep" integer NOT NULL,
	"checkpoint" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" serial PRIMARY KEY NOT NULL,
	"night_id" text NOT NULL,
	"work_item_id" integer,
	"kind" text NOT NULL,
	"data" jsonb NOT NULL,
	"at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "nights" (
	"id" text PRIMARY KEY NOT NULL,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"ended_at" timestamp,
	"status" "night_status" DEFAULT 'running' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"issue_key" text NOT NULL,
	"rule" text NOT NULL,
	"file" text NOT NULL,
	"line" integer NOT NULL,
	"message" text NOT NULL,
	"effort_min" integer NOT NULL,
	"status" "work_item_status" DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"branch" text,
	"pr_number" integer,
	"park_reason" text,
	"last_feedback" text,
	"night_id" text NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "work_items_issue_key_unique" UNIQUE("issue_key")
);
--> statement-breakpoint
ALTER TABLE "checkpoints" ADD CONSTRAINT "checkpoints_work_item_id_work_items_id_fk" FOREIGN KEY ("work_item_id") REFERENCES "public"."work_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_night_id_nights_id_fk" FOREIGN KEY ("night_id") REFERENCES "public"."nights"("id") ON DELETE no action ON UPDATE no action;