import { existsSync as nodeExistsSync } from "node:fs";
import { promisify } from "node:util";
import { execFile as execFileCb } from "node:child_process";
import type { Db, WorkItem } from "@moonlighter/db";
import { events, eq } from "@moonlighter/db";
import type { Config } from "@moonlighter/shared";
import type { Logger } from "pino";
import type { SonarClient } from "./integrations/sonar.js";
import type { GitHubClient } from "./integrations/github.js";
import type { FixDeps } from "./workflows/tools.js";
import { scout } from "./agents/scout.js";
import { resumeOrRun } from "./workflows/runner.js";
import { createNightBudget, OmegaSpendBudgetExceededError } from "./core/budget.js";
import { baselineGreen, postMergeCheck, type PostMergeDeps } from "./core/postmerge.js";
import { pushBranch, headSha } from "./integrations/git.js";

const execFile = promisify(execFileCb);

/**
 * Query functions used by runNight.
 * Can be overridden for testing.
 */
export interface NightQueries {
  nextQueued(db: Db): Promise<WorkItem | null>;
  inProgress(db: Db): Promise<WorkItem[]>;
  getItem(db: Db, id: number): Promise<WorkItem | null>;
  updateItem(db: Db, id: number, patch: Partial<WorkItem>): Promise<void>;
  recordEvent(db: Db, e: { nightId: string; workItemId?: number | null; kind: string; data: unknown }): Promise<void>;
    nightSpendUsd(db: Db, nightId: string): Promise<number>;
  countQueued(db: Db): Promise<number>;
  activeFiles(db: Db): Promise<Set<string>>;
  knownKeys(db: Db): Promise<Set<string>>;
  enqueueIssues(db: Db, nightId: string, issues: import("@moonlighter/shared").SonarIssue[]): Promise<number>;
}

/**
 * Options for the night loop.
 */
export interface NightOptions {
  maxItems: number;
  hours: number;
  stopFile: string;
  budgetUsd: number;
  maxPrsPerHour: number;
  maxAttemptsPerHour: number;
  heartbeatMs: number;
  rescoutMs: number;
  untilEmpty?: boolean;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Dependencies for runNight.
 */
export interface NightDeps {
  db: Db;
  cfg: Config;
  log: Logger;
  nightId: string;
  sonar: SonarClient;
  github: GitHubClient;
  fixDeps: FixDeps;
  q?: Partial<NightQueries>;
  scoutFn?: typeof scout;
  resumeOrRunFn?: typeof resumeOrRun;
  existsSync?: (path: string) => boolean;
  baselineFn?: typeof baselineGreen;
  postMergeFn?: typeof postMergeCheck;
  budgetFactory?: typeof createNightBudget;
}

/**
 * Summary of a night run.
 */
export interface NightSummary {
  nightId: string;
  merged: number;
  parked: number;
  failed: number;
  requeued: number;
  reverted: number;
  costUsd: number;
  debtBefore: number;
  debtAfter: number;
  stoppedBy: "done" | "stop_file" | "budget" | "time" | "max_items";
}

/**
 * Track PR_opened events by timestamp.
 */
interface PrOpenedEvent {
  timestamp: number;
  prNumber: number;
}

/**
 * Create a PR opened tracker for rate limiting.
 */
function createPrOpenedTracker() {
  const events: PrOpenedEvent[] = [];

  return {
    events,
    add(prNumber: number, ts: number) {
      events.push({ timestamp: ts, prNumber });
    },
    countInLastHour(now: number): number {
      const hourAgo = now - 60 * 60 * 1000;
      return events.filter((e) => e.timestamp > hourAgo).length;
    },
    oldestInLastHour(now: number): number | null {
      const hourAgo = now - 60 * 60 * 1000;
      const inWindow = events.filter((e) => e.timestamp > hourAgo);
      if (inWindow.length === 0) return null;
      return Math.min(...inWindow.map((e) => e.timestamp));
    },
  };
}

/**
 * Track attempt timestamps for attempt rate limiting.
 */
function createAttemptTracker() {
  const timestamps: number[] = [];

  return {
    timestamps,
    add(ts: number) {
      timestamps.push(ts);
    },
    countInLastHour(now: number): number {
      const hourAgo = now - 60 * 60 * 1000;
      return timestamps.filter((t) => t > hourAgo).length;
    },
    oldestInLastHour(now: number): number | null {
      const hourAgo = now - 60 * 60 * 1000;
      const inWindow = timestamps.filter((t) => t > hourAgo);
      if (inWindow.length === 0) return null;
      return Math.min(...inWindow);
    },
  };
}

/**
 * Process a single work item.
 */
async function processItem(
  item: WorkItem,
  deps: {
    db: Db;
    cfg: Config;
    log: Logger;
    fixDeps: FixDeps;
    queries: NightQueries;
    recordEvent: (kind: string, data: unknown, workItemId?: number | null) => Promise<void>;
    budgetUsd: number;
    nightId: string;
    budgetFactory?: typeof createNightBudget;
  },
  model: unknown,
  resumeOrRunFn: typeof resumeOrRun
): Promise<{ status: "merged" | "parked" | "requeued" | "failed" }> {
  const { db, cfg, log, fixDeps, queries, recordEvent, budgetUsd, nightId, budgetFactory } = deps;

  // Check budget before running
  const total = await queries.nightSpendUsd(db, nightId);
  if (total >= budgetUsd) {
    throw new Error("budget exceeded");
  }

  // Create budget wrapper
  const budget = (budgetFactory ?? createNightBudget)({
    nightId,
    budgetUsd,
    cfg,
    spentUsd: total,
    baseModel: model as import("@future-agi/omega-core").ModelProvider,
  });

  // Wrap fixDeps with budget model
  const budgetedFixDeps: FixDeps = {
    ...fixDeps,
    model: budget.model,
  };

  let budgetExceeded = false;
  try {
    const result = await resumeOrRunFn(item, budgetedFixDeps);

    // Record omega spend after workflow completes
    const snapshot = budget.ledger.snapshot();
    const delta = snapshot.usd - total;
    if (delta > 0) {
      await recordEvent("omega.spend", {
        issueKey: item.issueKey,
        costUsd: delta,
        inputTokens: snapshot.inputTokens,
        outputTokens: snapshot.outputTokens,
      }, item.id);
    }

    // Read item back and tally by stored status
    const updatedItem = await queries.getItem(db, item.id);
    if (!updatedItem) {
      return { status: "failed" };
    }

    // Handle stored status
    if (updatedItem.status === "merged") {
      // Run git fetch
      try {
        await execFile("git", ["fetch", "origin", cfg.target.baseBranch], {
          cwd: cfg.target.repoPath,
        });
      } catch (err) {
        log.error({ err }, "Failed to fetch base branch");
      }
      await recordEvent("item.merged", { issueKey: item.issueKey, prNumber: updatedItem.prNumber }, item.id);
      return { status: "merged" };
    } else if (updatedItem.status === "parked") {
      // Use the item's actual parkReason and prNumber from the database
      await recordEvent("item.parked", { 
        issueKey: item.issueKey, 
        reason: updatedItem.parkReason ?? "parked",
        prNumber: updatedItem.prNumber,
      }, item.id);
      return { status: "parked" };
    } else if (updatedItem.status === "queued") {
      // If workflow result is not succeeded, mark as failed even if status is queued
      if (result.status !== "succeeded") {
        const errorReason = result.error ?? `workflow ${result.status}`;
        log.warn({ issueKey: item.issueKey, status: result.status, error: result.error }, "item failed");
        await queries.updateItem(db, item.id, {
          status: "failed",
          parkReason: errorReason,
        });
        await recordEvent("item.failed", { issueKey: item.issueKey, reason: errorReason }, item.id);
        return { status: "failed" };
      }
      const lastFeedback = result.error ?? "";
      await recordEvent("item.requeued", { issueKey: item.issueKey, feedback: lastFeedback.slice(0, 300) }, item.id);
      return { status: "requeued" };
    } else {
      // Any other status (in_progress, failed) - mark as failed
      const errorReason = result.error ?? `workflow ${result.status}`;
      log.warn({ issueKey: item.issueKey, status: result.status, error: result.error }, "item failed");
      await queries.updateItem(db, item.id, {
        status: "failed",
        parkReason: errorReason,
      });
      await recordEvent("item.failed", { issueKey: item.issueKey, reason: errorReason }, item.id);
      return { status: "failed" };
    }
  } catch (err) {
    // Check if budget exceeded
    const errorMsg = err instanceof Error ? err.message : String(err);
    if (errorMsg.includes("SpendBudget") || err instanceof OmegaSpendBudgetExceededError) {
      budgetExceeded = true;
    } else {
      const message = err instanceof Error ? err.message : String(err);
      await queries.updateItem(db, item.id, {
        status: "failed",
        parkReason: message.slice(0, 300),
      });
      await recordEvent("item.failed", { issueKey: item.issueKey, reason: message.slice(0, 300) }, item.id);
    }
  } finally {
    // Record omega spend even if workflow errored (but not on budget exceeded)
    if (!budgetExceeded) {
      const snapshot = budget.ledger.snapshot();
      const delta = snapshot.usd - total;
      if (delta > 0) {
        await recordEvent("omega.spend", {
          issueKey: item.issueKey,
          costUsd: delta,
          inputTokens: snapshot.inputTokens,
          outputTokens: snapshot.outputTokens,
        }, item.id);
      }
    }
  }

  // Rethrow budget exceeded after recording spend
  if (budgetExceeded) {
    throw new Error("budget exceeded");
  }

  // Return failed for non-budget errors (item already marked)
  // Note: item.failed event is recorded in the catch blocks above
  return { status: "failed" };
}

/**
 * Run the night loop.
 */
export async function runNight(deps: NightDeps, opts: NightOptions): Promise<NightSummary> {
  const { db, cfg, log, nightId, sonar, github, fixDeps, q } = deps;

  const now = opts.now ?? (() => Date.now());
  const sleep = opts.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const hoursMs = opts.hours * 60 * 60 * 1000;
  const existsSync = deps.existsSync ?? nodeExistsSync;

  // Import queries
  const dbQueries = await import("@moonlighter/db").then((mod) => ({
    nextQueued: mod.nextQueued,
    inProgress: mod.inProgress,
    getItem: mod.getItem,
    updateItem: mod.updateItem,
    recordEvent: mod.recordEvent,
    nightSpendUsd: mod.nightSpendUsd,
    countQueued: mod.countQueued,
    activeFiles: mod.activeFiles,
    knownKeys: mod.knownKeys,
    enqueueIssues: mod.enqueueIssues,
  }));

  const queries: NightQueries = {
    ...dbQueries,
    ...q,
  };

  const scoutFn = deps.scoutFn ?? scout;
  const resumeOrRunFn = deps.resumeOrRunFn ?? resumeOrRun;

  // Track PR openings for rate limiting
  const prOpenedTracker = createPrOpenedTracker();

  // Track attempt starts for attempt rate limiting
  const attemptTracker = createAttemptTracker();

  // Track metrics
  let merged = 0;
  let parked = 0;
  let failed = 0;
  let requeued = 0;
  let reverted = 0;
  let processedCount = 0;

  // Helper to record events
  const recordEvent = async (kind: string, data: unknown, workItemId?: number | null) => {
    await queries.recordEvent(db, { nightId, workItemId, kind, data });
    log.info({ event: kind, workItemId: workItemId ?? undefined, data }, kind);
  };

  // Wrap github.openPr to intercept PR opening
  const originalOpenPr = github.openPr.bind(github);
  const wrappedGitHub: GitHubClient = {
    ...github,
    async openPr(opts: { branch: string; title: string; body: string }): Promise<number> {
      const prNumber = await originalOpenPr(opts);
      await recordEvent("pr.opened", { prNumber, branch: opts.branch, title: opts.title });
      prOpenedTracker.add(prNumber, now());
      return prNumber;
    },
  };

  // 1. Record night.started or night.continued
  // Check if night already has a started event
  const eventRows = await db.select({ kind: events.kind }).from(events).where(eq(events.nightId, nightId)).limit(10);
  const hasStartedEvent = eventRows.some((e) => e.kind === "night.started");
  
  const budgetData = {
    budgetUsd: opts.budgetUsd,
    hours: opts.hours,
    maxItems: opts.maxItems,
    maxPrsPerHour: opts.maxPrsPerHour,
  };
  
  if (hasStartedEvent) {
    await recordEvent("night.continued", budgetData);
  } else {
    await recordEvent("night.started", budgetData);
  }

  // Get debt before
  let debtBefore = -1;
  try {
    debtBefore = await sonar.debtMinutes();
    if (debtBefore >= 0) {
      await recordEvent("debt.measured", { debt: debtBefore });
    }
  } catch (err) {
    log.error({ err }, "Failed to get initial debt minutes");
  }

  const startTime = now();
  let lastHeartbeatTime = now();

  // Helper to emit a heartbeat if enough time has passed
  const emitHeartbeat = async (onHold?: "budget"): Promise<void> => {
    if (now() - lastHeartbeatTime >= opts.heartbeatMs) {
      const spend = await queries.nightSpendUsd(db, nightId);
      const totalElapsedMs = now() - startTime;
      const queuedCount = await queries.countQueued(db);
      const heartbeatData: Record<string, unknown> = {
        queued: queuedCount,
        merged,
        parked,
        costUsd: spend,
        elapsedMin: Math.floor(totalElapsedMs / 60000),
      };
      if (onHold) {
        heartbeatData["onHold"] = onHold;
      }
      await recordEvent("heartbeat", heartbeatData);
      lastHeartbeatTime = now();
    }
  };

  // Helper to check stop conditions (checked BEFORE each item)
  const checkStopCondition = async (ignoreBudget = false): Promise<NightSummary["stoppedBy"] | null> => {
    // STOP file
    if (existsSync(opts.stopFile)) {
      return "stop_file";
    }

    // Budget
    if (!ignoreBudget) {
      const spend = await queries.nightSpendUsd(db, nightId);
      if (spend >= opts.budgetUsd) {
        return "budget";
      }
    }

    // Time
    const elapsedMs = now() - startTime;
    if (elapsedMs >= hoursMs) {
      return "time";
    }

    // Max items
    if (processedCount >= opts.maxItems) {
      return "max_items";
    }

    return null;
  };

  // Enter budget hold loop: wait until STOP file or time elapsed, emitting heartbeats
  const enterBudgetHold = async (): Promise<NightSummary["stoppedBy"]> => {
    const costUsd = await queries.nightSpendUsd(db, nightId);
    const elapsedMin = Math.floor((now() - startTime) / 60000);
    await recordEvent("budget.reached", { costUsd, budgetUsd: opts.budgetUsd, elapsedMin });

    // Hold loop: sleep and emit heartbeats until STOP file or time elapsed
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- infinite loop requires while(true)
    while (true) {
      // Check for STOP file
      if (existsSync(opts.stopFile)) {
        return "stop_file";
      }

      // Check time elapsed
      const elapsedMs = now() - startTime;
      if (elapsedMs >= hoursMs) {
        return "budget";
      }

      // Emit heartbeat with onHold
      await emitHeartbeat("budget");

      // Sleep one heartbeat interval
      await sleep(opts.heartbeatMs);
    }
  };

  // Finish night and return summary
  const finishNight = async (stoppedBy: NightSummary["stoppedBy"]): Promise<NightSummary> => {
    let debtAfter = -1;
    try {
      debtAfter = await sonar.debtMinutes();
    } catch (err) {
      log.error({ err }, "Failed to get final debt minutes");
    }

    const costUsd = await queries.nightSpendUsd(db, nightId);

    const summary: NightSummary = {
      nightId,
      merged,
      parked,
      failed,
      requeued,
      reverted,
      costUsd,
      debtBefore,
      debtAfter,
      stoppedBy,
    };

    await recordEvent("night.finished", summary);

    // Update nights row
    const { finishNight: dbFinishNight } = await import("@moonlighter/db");
    const status = stoppedBy === "done" || stoppedBy === "time" || stoppedBy === "max_items" ? "finished" : "stopped";
    await dbFinishNight(db, nightId, status);

    return summary;
  };

  // 2. Resume in-progress items BEFORE scouting
  const inProgressItems = await queries.inProgress(db);
  for (const item of inProgressItems) {
    // Wrap runTirion to record costs
    const originalRunTirion = fixDeps.runTirion.bind(fixDeps);
    const wrappedFixDeps: FixDeps = {
      ...fixDeps,
      github: wrappedGitHub,
      runTirion: async (runOpts) => {
        const result = await originalRunTirion(runOpts);
        await recordEvent("tirion.finished", {
          issueKey: item.issueKey,
          status: result.status,
          costUsd: result.costUsd,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
        }, item.id);
        return result;
      },
    };

    try {
      const result = await processItem(
        item,
        {
          db,
          cfg,
          log,
          fixDeps: wrappedFixDeps,
          queries,
          recordEvent,
          budgetUsd: opts.budgetUsd,
          nightId,
          budgetFactory: deps.budgetFactory,
        },
        fixDeps.model,
        resumeOrRunFn
      );

      // Tally result
      switch (result.status) {
        case "merged":
          merged++;
          break;
        case "parked":
          parked++;
          break;
        case "requeued":
          requeued++;
          break;
        case "failed":
          failed++;
          break;
      }
    } catch (err) {
      if (err instanceof Error && err.message === "budget exceeded") {
        if (opts.untilEmpty) {
          return await finishNight("budget");
        }
        const holdResult = await enterBudgetHold();
        return await finishNight(holdResult);
      }
      const message = err instanceof Error ? err.message : String(err);
      await queries.updateItem(db, item.id, {
        status: "failed",
        parkReason: message.slice(0, 300),
      });
      failed++;
      log.error({ err, issueKey: item.issueKey }, "Failed to resume in-progress item");
    }
  }

  // Run baseline check after resuming in-progress items, before first scout
  const baselineFn = deps.baselineFn ?? baselineGreen;
  const postMergeFn = deps.postMergeFn ?? postMergeCheck;
  const postMergeDeps: PostMergeDeps = {
    cfg,
    github,
    sonar,
    git: { pushBranch, headSha },
    log,
    ghToken: cfg.secrets.ghToken,
    recordEvent,
  };
  const baselineOk = await baselineFn(postMergeDeps);

  // Scout once, then loop
  await scoutFn({ sonar, github, db, cfg, nightId, log });
  let lastScoutTime = now();

  // Process items from the queue
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- infinite loop requires while(true)
  while (true) {
    // Check stop conditions before each item
    const stopCondition = await checkStopCondition();
    if (stopCondition) {
      const holdReason = stopCondition === "budget" && !opts.untilEmpty ? await enterBudgetHold() : stopCondition;
      return await finishNight(holdReason);
    }

    // Take next queued item
    const item = await queries.nextQueued(db);

    if (!item) {
      // untilEmpty: re-scout once immediately, then finish if still empty
      if (opts.untilEmpty) {
        await scoutFn({ sonar, github, db, cfg, nightId, log });
        const nextItem = await queries.nextQueued(db);
        if (!nextItem) {
          return await finishNight("done");
        }
        // Found something after scout - process it on next iteration
        continue;
      }

      // Heartbeat while idle
      await emitHeartbeat();

      // Re-scout when queue is empty
      if (now() - lastScoutTime >= opts.rescoutMs) {
        await scoutFn({ sonar, github, db, cfg, nightId, log });
        lastScoutTime = now();
      }

      // Wait before next poll
      await sleep(opts.heartbeatMs);
      continue;
    }

    // Heartbeat check even when processing items
    await emitHeartbeat();

    // PR rate limit check before running
    const prsInLastHour = prOpenedTracker.countInLastHour(now());
    if (prsInLastHour >= opts.maxPrsPerHour) {
      const oldestTs = prOpenedTracker.oldestInLastHour(now());
      if (oldestTs !== null) {
        const waitMs = oldestTs + 60 * 60 * 1000 - now();
        if (waitMs > 0) {
          // Never sleep longer than heartbeatMs at a time
          // Check stop conditions and emit heartbeats while waiting
          let remaining = waitMs;
          while (remaining > 0) {
            const sleepMs = Math.min(remaining, opts.heartbeatMs);
            await sleep(sleepMs);
            remaining -= sleepMs;

            // Check stop conditions during rate limit wait
            // Use ignoreBudget=true: budget stop should trigger hold loop, not immediate finish
            const stopCondition = await checkStopCondition(true);
            if (stopCondition && stopCondition !== "budget") {
              return await finishNight(stopCondition);
            }
            // If budget is hit, enter hold loop
            if (stopCondition === "budget" && !opts.untilEmpty) {
              const holdResult = await enterBudgetHold();
              return await finishNight(holdResult);
            }

            // Emit heartbeat if needed
            await emitHeartbeat();
          }
        }
      }
    }

    // Attempt rate limit check (skip in untilEmpty mode)
    if (!opts.untilEmpty) {
      const attemptsInLastHour = attemptTracker.countInLastHour(now());
      if (attemptsInLastHour >= opts.maxAttemptsPerHour) {
        const oldestTs = attemptTracker.oldestInLastHour(now());
        if (oldestTs !== null) {
          const waitMs = oldestTs + 60 * 60 * 1000 - now();
          if (waitMs > 0) {
            const waitMin = Math.ceil(waitMs / 60000);
            await recordEvent("pace.wait", { attemptsInLastHour, maxAttemptsPerHour: opts.maxAttemptsPerHour, waitMin });

            // Wait in chunks, checking stop conditions
            let remaining = waitMs;
            while (remaining > 0) {
              const sleepMs = Math.min(remaining, opts.heartbeatMs);
              await sleep(sleepMs);
              remaining -= sleepMs;

              // Check stop conditions during attempt rate limit wait
              const stopCondition = await checkStopCondition(true);
              if (stopCondition) {
                // "budget" case: enter hold loop unless untilEmpty
                // Note: at this point stopCondition is truthy (budget/stop_file/time/max_items)
                // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
                if (stopCondition === "budget" && !opts.untilEmpty) {
                  const holdResult = await enterBudgetHold();
                  return await finishNight(holdResult);
                }
                return await finishNight(stopCondition);
              }

              // Emit heartbeat if needed
              await emitHeartbeat();
            }
          }
        }
      }
    }

    // Track attempt start
    attemptTracker.add(now());

    // Wrap runTirion to record costs for this item
    const originalRunTirion = fixDeps.runTirion.bind(fixDeps);
    const wrappedFixDeps: FixDeps = {
      ...fixDeps,
      github: wrappedGitHub,
      runTirion: async (runOpts) => {
        const result = await originalRunTirion(runOpts);
        await recordEvent("tirion.finished", {
          issueKey: item.issueKey,
          status: result.status,
          costUsd: result.costUsd,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
        }, item.id);
        return result;
      },
    };

    try {
      const result = await processItem(
        item,
        {
          db,
          cfg,
          log,
          fixDeps: wrappedFixDeps,
          queries,
          recordEvent,
          budgetUsd: opts.budgetUsd,
          nightId,
          budgetFactory: deps.budgetFactory,
        },
        fixDeps.model,
        resumeOrRunFn
      );

      // Tally result
      switch (result.status) {
        case "merged": {
          merged++;
          // Run post-merge check
          const updatedItem = await queries.getItem(db, item.id);
          const pmResult = await postMergeFn(postMergeDeps, updatedItem ?? item, baselineOk);
          await recordEvent("postmerge", { issueKey: item.issueKey, result: pmResult });

          if (pmResult === "reverted" || pmResult === "revert_failed") {
            // Item was merged but got reverted
            merged--;
            reverted++;
            // Check if the item became parked
            const revertedItem = await queries.getItem(db, item.id);
            if (revertedItem?.status === "parked") {
              parked++;
            }
          }
          break;
        }
        case "parked":
          parked++;
          break;
        case "requeued":
          requeued++;
          break;
        case "failed":
          failed++;
          break;
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.message === "budget exceeded") {
        if (opts.untilEmpty) {
          return await finishNight("budget");
        }
        const holdResult = await enterBudgetHold();
        return await finishNight(holdResult);
      }
      const message = err instanceof Error ? err.message : String(err);
      await queries.updateItem(db, item.id, {
        status: "failed",
        parkReason: message.slice(0, 300),
      });
      failed++;
      log.error({ err, issueKey: item.issueKey }, "Failed to process item");
    }

    processedCount++;
    lastHeartbeatTime = now();

    // Re-scout if needed
    if (now() - lastScoutTime >= opts.rescoutMs) {
      await scoutFn({ sonar, github, db, cfg, nightId, log });
      lastScoutTime = now();
    }
  }
}
