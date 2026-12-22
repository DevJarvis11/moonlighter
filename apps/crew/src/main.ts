#!/usr/bin/env node
import process from "node:process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "@moonlighter/shared";
import { createDb, migrate, startNight, latestRunningNight, recordEvent } from "@moonlighter/db";
import { createLogger } from "./core/logger.js";
import { createSonar } from "./integrations/sonar.js";
import { createGitHub } from "./integrations/github.js";
import { runTests } from "./core/guards.js";
import { createDbStore } from "./workflows/tools.js";
import { createModelProvider } from "./integrations/model.js";
import { runTirion } from "./integrations/tirion.js";
import { selectCandidates } from "./agents/scout.js";
import { runNight } from "./night.js";
import { seedDemoRepo, createDemoSonar, createDemoGitHub, createDemoConfig, demoPaths, createDemoModel, demoBudgetFactory } from "./demo.js";

function printUsage(): never {
  console.log(`Usage: crew <command> [options]

Commands:
  run [--max-items N] [--hours H] [--budget USD] [--until-empty] [--demo]   Run the night loop
  resume [--demo]                                                            Resume (run with max-items 0, implies --until-empty)
  report [--night <id>]                                                      Generate morning report
  dashboard [--port 4646]                                                    Live dashboard server

Run options:
  --max-items N  Max items to process (default: 50)
  --hours H      Max hours to run (default: 7)
  --budget USD   Budget in USD (default: 10)
  --until-empty  Stop when queue is empty instead of heartbeating
  --demo         Run in demo mode (no external APIs, local fake repo)

Resume options:
  --demo         Resume in demo mode

Report options:
  --night <id>   Night ID to report (default: latest night)

Dashboard options:
  --port  Port to listen on (default: 4646)`);
  process.exit(1);
}

function parseArgs(args: string[]): { command: string; opts: Record<string, string | boolean> } {
  const command = args[0];
  const opts: Record<string, string | boolean> = {};

  for (let i = 1; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = args[i + 1];
      if (next && !next.startsWith("--")) {
        opts[key] = next;
      } else {
        opts[key] = true;
      }
    }
  }

  return { command, opts };
}

async function findRepoRoot(): Promise<string> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  let repoRoot = process.cwd();
  while (repoRoot !== "/") {
    try {
      await fs.access(path.join(repoRoot, "moonlighter.config.yaml"));
      break;
    } catch {
      repoRoot = path.dirname(repoRoot);
    }
  }
  return repoRoot;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    printUsage();
  }

  // Load env file if exists
  const envFile = process.env["MOONLIGHTER_ENV"] ?? ".env";
  if (existsSync(envFile)) {
    process.loadEnvFile(join(process.cwd(), envFile));
  }

  const { command, opts } = parseArgs(args);

  // Find repo root
  const repoRoot = await findRepoRoot();

  // Check for demo mode
  const isDemo = opts["demo"] === true;

  // In demo mode, set placeholder env values before loadConfig (only if not set)
  if (isDemo) {
    if (!process.env["AWS_BEARER_TOKEN_BEDROCK"]) process.env["AWS_BEARER_TOKEN_BEDROCK"] = "demo";
    if (!process.env["SONAR_TOKEN"]) process.env["SONAR_TOKEN"] = "demo";
    if (!process.env["GH_TOKEN"]) process.env["GH_TOKEN"] = "demo";
    if (!process.env["DATABASE_URL"]) process.env["DATABASE_URL"] = "demo";
  }

  // Load config
  const fs = await import("node:fs/promises");
  const yamlText = await fs.readFile(join(repoRoot, "moonlighter.config.yaml"), "utf-8");
  let cfg = loadConfig(process.env, yamlText);

  // In demo mode, override config with demo values
  if (isDemo) {
    cfg = createDemoConfig(repoRoot, cfg);
  }

  // Create db connection
  const { db, pool } = createDb(cfg.secrets.databaseUrl);

  if (command === "scout") {
    if (!opts["dry-run"]) {
      console.log("Error: scout requires --dry-run");
      process.exit(1);
    }

    const sonar = createSonar(cfg);
    const github = createGitHub(cfg);

    const issues = await sonar.searchIssues();
    const openPrFiles = await github.openPrFiles();
    const known = new Set<string>(); // No db for dry-run

    const candidates = selectCandidates(issues, {
      allow: cfg.rules.allow,
      approvalOnly: cfg.rules.approvalOnly,
      forbidden: cfg.limits.forbiddenPaths,
      maxEffortMinutes: cfg.limits.maxEffortMinutes,
      openPrFiles,
      known,
    });

    // Print as table
    console.log("\nSelected candidates:\n");
    if (candidates.length === 0) {
      console.log("No candidates found.");
    } else {
      console.log("Rule".padEnd(40) + "File".padEnd(50) + "Effort(min)");
      console.log("-".repeat(100));
      for (const c of candidates) {
        console.log(c.rule.padEnd(40) + c.file.padEnd(50) + String(c.effortMin));
      }
    }

    await pool.end();
    process.exit(0);
  }

  // Run or resume
  if (command !== "run" && command !== "resume" && command !== "report" && command !== "dashboard") {
    console.log(`Unknown command: ${command}`);
    printUsage();
  }

  // Migrate database
  await migrate(db);

  // Handle report command
  if (command === "report") {
    const { loadReportData } = await import("./report/data.js");
    const { renderReport } = await import("./report/render.js");
    const { writeEditorial } = await import("./agents/editor.js");
    const { mkdir, writeFile } = await import("node:fs/promises");

    // Determine night ID
    const nightIdOpt = opts["night"];
    let targetNightId: string;
    
    if (typeof nightIdOpt === "string") {
      targetNightId = nightIdOpt;
    } else {
      // Get latest night
      const latestNight = await latestRunningNight(db);
      if (!latestNight) {
        console.log("No nights found in database");
        await pool.end();
        process.exit(1);
      }
      targetNightId = latestNight;
    }

    // Load report data
    const reportData = await loadReportData(db, targetNightId, cfg);

    // Generate editorial
    const model = isDemo ? createDemoModel(cfg.model.id) : createModelProvider(cfg);
    const editorial = await writeEditorial(model, reportData);
    
    console.log(`editorial: ${editorial.source}`);

    // Render report
    const { html, md } = renderReport(reportData, editorial);

    // Ensure reports directory exists
    const reportsDir = join(repoRoot, "reports");
    await mkdir(reportsDir, { recursive: true });

    // Write files
    const htmlPath = join(reportsDir, `${targetNightId}.html`);
    const mdPath = join(reportsDir, `${targetNightId}.md`);
    
    await writeFile(htmlPath, html, "utf-8");
    await writeFile(mdPath, md, "utf-8");

    console.log(htmlPath);
    console.log(mdPath);

    await pool.end();
    process.exit(0);
  }

  // Handle dashboard command
  if (command === "dashboard") {
    const { createDashboardServer } = await import("./dashboard/server.js");
    const { buildDashboardState } = await import("./dashboard/state.js");
    const { buildHistory } = await import("./dashboard/history.js");
    const { dashboardRows, historyRows } = await import("@moonlighter/db");
    const { createRunController, defaultControlDeps } = await import("./dashboard/control.js");

    const portStr = opts["port"];
    const port = typeof portStr === "string" ? parseInt(portStr, 10) : 4646;

    // Build controller
    const controlDeps = defaultControlDeps(repoRoot, { hours: 7, budgetUsd: 6 });
    controlDeps.stopFile = join(repoRoot, "STOP");
    controlDeps.pidFile = join(repoRoot, ".moonlighter", "crew.pid");
    const controller = createRunController(controlDeps);

    const getState = async () => {
      const rows = await dashboardRows(db);
      return buildDashboardState(rows, cfg, new Date());
    };

    const getHistory = async () => {
      const rows = await historyRows(db);
      return buildHistory(rows, cfg);
    };

    const control = {
      status: async () => {
        // Get latest night status and last activity
        const rows = await dashboardRows(db);
        const nightStatus = rows.night?.status ?? null;
        const lastActivityAt = rows.events.length > 0 ? rows.events[0].at : null;
        return controller.status({ nightStatus, lastActivityAt });
      },
      start: async (body: unknown) => {
        const rows = await dashboardRows(db);
        const nightStatus = rows.night?.status ?? null;
        const lastActivityAt = rows.events.length > 0 ? rows.events[0].at : null;
        return controller.start(body, { nightStatus, lastActivityAt });
      },
      stop: async () => {
        const rows = await dashboardRows(db);
        const nightStatus = rows.night?.status ?? null;
        const lastActivityAt = rows.events.length > 0 ? rows.events[0].at : null;
        return controller.stop({ nightStatus, lastActivityAt });
      },
      pullPlug: () => Promise.resolve(controller.pullPlug()),
    };

    const server = createDashboardServer({
      getState: async () => getState(),
      intervalMs: 3000,
      getHistory: async () => getHistory(),
      control,
      port,
      files: {
        runsDir: join(repoRoot, "runs"),
        reportsDir: join(repoRoot, "reports"),
        verifyScript: join(repoRoot, "scripts", "verify-run.mjs"),
      },
      target: cfg.target,
    });

    server.listen(port, "127.0.0.1", () => {
      console.log(`Mission Control on http://127.0.0.1:${String(port)}`);
    });

    return;
  }

  // In demo mode, seed the demo repo
  if (isDemo) {
    await seedDemoRepo(repoRoot);
  }

  // Check for a running night that needs to be continued
  let nightId: string;
  const existingNightId = await latestRunningNight(db);
  
  if (existingNightId) {
    nightId = existingNightId;
    console.log(`Continuing night ${nightId}`);
  } else {
    // Start a new night
    nightId = await startNight(db);
  }

  // Create logger
  const log = createLogger({ nightId, runsDir: "runs" });

  // Handle signals - record interruption and leave night running
  let signalInterrupted = false;
  const handleSignal = (): void => {
    if (signalInterrupted) return;
    signalInterrupted = true;
    console.log("shutdown");
    
    // Record interruption event (sync, not async)
    recordEvent(db, {
      nightId,
      kind: "night.interrupted",
      data: { signal: "SIGINT" },
    }).catch(() => {});
    
    pool.end().catch(() => {});
    process.exit(130);
  };

  process.on("SIGINT", handleSignal);
  process.on("SIGTERM", handleSignal);

  // Build deps
  const { stateFile: githubStateFile, originDir } = demoPaths(repoRoot);
  
  const sonar = isDemo ? createDemoSonar(githubStateFile) : createSonar(cfg);
  const github = isDemo ? createDemoGitHub(githubStateFile, originDir) : createGitHub(cfg);
  const store = createDbStore(db);
  const model = isDemo ? createDemoModel(cfg.model.id) : createModelProvider(cfg);

  // Import git functions
  const git = await import("./integrations/git.js");

  const fixDeps = {
    cfg,
    sonar,
    github,
    git: {
      ensureWorktree: git.ensureWorktree,
      headSha: git.headSha,
      commitAll: git.commitAll,
      pushBranch: git.pushBranch,
      headMessage: git.headMessage,
      diffAgainstBase: git.diffAgainstBase,
    },
    runTirion,
    runTests,
    store,
    model,
    log,
    promptDir: join(repoRoot, "runs", "prompts"),
  };

  // Determine options
  const isResume = command === "resume";
  
  const maxItemsStr = opts["max-items"];
  const hoursStr = opts["hours"];
  const budgetStr = opts["budget"];
  const untilEmpty = isResume || opts["until-empty"] === true;
  
  const maxItems = isResume ? 0 : (typeof maxItemsStr === "string" ? parseInt(maxItemsStr, 10) : 50);
  const hours = typeof hoursStr === "string" ? parseFloat(hoursStr) : 7;
  const budget = isDemo ? 1 : (typeof budgetStr === "string" ? parseFloat(budgetStr) : 10);

  const nightOpts = {
    maxItems,
    hours,
    stopFile: join(repoRoot, "STOP"),
    budgetUsd: budget,
    maxPrsPerHour: 4,
    maxAttemptsPerHour: 4,
    heartbeatMs: 5 * 60 * 1000,
    rescoutMs: 30 * 60 * 1000,
    untilEmpty,
  };

  try {
    const result = await runNight(
      {
        db: db,
        cfg,
        log,
        nightId,
        sonar,
        github,
        fixDeps,
        budgetFactory: isDemo ? demoBudgetFactory : undefined,
      },
      nightOpts
    );

    console.log(JSON.stringify(result, null, 2));
    await pool.end();
    process.exit(0);
  } catch (err: unknown) {
    log.error({ err }, "Night failed");
    console.error(err);
    await pool.end();
    process.exit(1);
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
