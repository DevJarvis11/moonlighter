import { spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, unlinkSync, writeFileSync, readFileSync, closeSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import process from "node:process";

export type RunState = "idle" | "running" | "stopping" | "interrupted";
export type RunSource = "dashboard" | "terminal" | null;

export interface RunStatus {
  state: RunState;
  pid: number | null;
  source: RunSource;
  pids: number[];
  stopFilePresent: boolean;
  canStart: boolean;
  canStop: boolean;
  canPullPlug: boolean;
  startLabel: "Start night" | "Resume night";
  defaults: { hours: number; budgetUsd: number };
}

export interface ControlDeps {
  repoRoot: string;
  stopFile: string;
  pidFile: string;
  consoleDir: string;
  defaults: { hours: number; budgetUsd: number };
  spawnRun: (args: string[], logPath: string) => { pid: number };
  isPidAlive: (pid: number) => boolean;
  readCmdline: (pid: number) => string | null;
  killGroup: (pid: number) => void;
  killPid: (pid: number) => void;
  listCrewPids: () => number[];
  now: () => Date;
}

export class ControlError extends Error {
  constructor(public status: 400 | 409, message: string) {
    super(message);
    this.name = "ControlError";
  }
}

export function buildRunCommand(repoRoot: string, args: string[]): { command: string; args: string[] } {
  const tsxCliPath = join(repoRoot, "node_modules", "tsx", "dist", "cli.mjs");
  const mainPath = join(repoRoot, "apps", "crew", "src", "main.ts");
  // Remove the leading "crew" argument if present
  const rest = args.length > 0 && args[0] === "crew" ? args.slice(1) : args;
  return {
    command: process.execPath,
    args: [tsxCliPath, mainPath, ...rest],
  };
}

function isOursAndAlive(deps: ControlDeps, pid: number): boolean {
  if (!deps.isPidAlive(pid)) return false;
  const cmdline = deps.readCmdline(pid);
  if (cmdline === null) return false;
  return cmdline.includes("main.ts") && cmdline.includes(" run");
}

function formatLocalTime(d: Date): string {
  const year = String(d.getFullYear());
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hour = String(d.getHours()).padStart(2, "0");
  const minute = String(d.getMinutes()).padStart(2, "0");
  const second = String(d.getSeconds()).padStart(2, "0");
  return `${year}${month}${day}-${hour}${minute}${second}`;
}

export function createRunController(deps: ControlDeps) {
  return {
    status(latest: { nightStatus: string | null; lastActivityAt: Date | null }): RunStatus {
      // Read pid file
      let pid: number | null = null;
      let pidIsOursAndAlive = false;
      
      if (existsSync(deps.pidFile)) {
        try {
          const pidStr = readFileSync(deps.pidFile, "utf-8").trim();
          pid = parseInt(pidStr, 10);
          if (!isNaN(pid)) {
            pidIsOursAndAlive = isOursAndAlive(deps, pid);
            if (!pidIsOursAndAlive && !deps.isPidAlive(pid)) {
              // Stale pid file: delete it
              unlinkSync(deps.pidFile);
              pid = null;
            }
          } else {
            pid = null;
          }
        } catch {
          pid = null;
        }
      }

      // Get terminal pids
      const terminalPids = deps.listCrewPids();

      const stopFilePresent = existsSync(deps.stopFile);

      // Determine source
      let source: RunSource;
      let pids: number[];
      if (pidIsOursAndAlive && pid !== null) {
        source = "dashboard";
        pids = [pid, ...terminalPids];
      } else if (terminalPids.length > 0) {
        source = "terminal";
        pids = terminalPids;
      } else {
        source = null;
        pids = [];
      }

      // Determine state
      let state: RunState;
      const now = deps.now();
      const twentyMinAgo = new Date(now.getTime() - 20 * 60 * 1000);

      if (pids.length > 0) {
        state = stopFilePresent ? "stopping" : "running";
      } else if (latest.nightStatus === "running" && latest.lastActivityAt !== null && latest.lastActivityAt >= twentyMinAgo) {
        state = stopFilePresent ? "stopping" : "running";
      } else if (latest.nightStatus === "running") {
        state = "interrupted";
      } else {
        state = "idle";
      }

      // Clean up stale pid file for running state
      if (pid !== null && !pidIsOursAndAlive && state === "running") {
        // Night is running but pid is stale - this is the remote case
        pid = null;
      }

      const canStart = state === "idle" || state === "interrupted";
      const canStop = state === "running";
      const canPullPlug = pids.length > 0;

      return {
        state,
        pid,
        source,
        pids,
        stopFilePresent,
        canStart,
        canStop,
        canPullPlug,
        startLabel: state === "interrupted" ? "Resume night" : "Start night",
        defaults: deps.defaults,
      };
    },

    start(input: unknown, latest: { nightStatus: string | null; lastActivityAt: Date | null }): { ok: true; pid: number; logPath: string } {
      // Validate input
      if (typeof input !== "object" || input === null) {
        throw new ControlError(400, "Invalid input: expected object with hours and budgetUsd");
      }
      const obj = input as Record<string, unknown>;
      
      if (typeof obj["hours"] !== "number" || !Number.isInteger(obj["hours"]) || obj["hours"] < 1 || obj["hours"] > 12) {
        throw new ControlError(400, "hours must be an integer between 1 and 12");
      }
      if (typeof obj["budgetUsd"] !== "number" || obj["budgetUsd"] < 0.5 || obj["budgetUsd"] > 20) {
        throw new ControlError(400, "budgetUsd must be a number between 0.5 and 20");
      }

      const status = this.status(latest);
      if (!status.canStart) {
        throw new ControlError(409, "A night is already running.");
      }

      // Delete STOP file if present
      if (existsSync(deps.stopFile)) {
        unlinkSync(deps.stopFile);
      }

      const hours = obj["hours"];
      const budgetUsd = obj["budgetUsd"];

      // Create log path
      const logPath = join(deps.consoleDir, `console-${formatLocalTime(deps.now())}.log`);
      mkdirSync(dirname(logPath), { recursive: true });

      // Spawn the run
      const child = deps.spawnRun(
        ["crew", "run", "--hours", String(hours), "--budget", String(budgetUsd)],
        logPath
      );

      // Write pid file
      mkdirSync(dirname(deps.pidFile), { recursive: true });
      writeFileSync(deps.pidFile, String(child.pid), "utf-8");

      return { ok: true, pid: child.pid, logPath };
    },

    stop(latest: { nightStatus: string | null; lastActivityAt: Date | null }): { ok: true } {
      const status = this.status(latest);
      if (!status.canStop) {
        throw new ControlError(409, "No night is running.");
      }

      const now = deps.now();
      writeFileSync(deps.stopFile, `requested from Mission Control at ${now.toISOString()}\n`, "utf-8");

      return { ok: true };
    },

    pullPlug(): { ok: true; pids: number[] } {
      // Read pid file
      let pid: number | null = null;
      let pidIsOursAndAlive = false;

      if (existsSync(deps.pidFile)) {
        try {
          const pidStr = readFileSync(deps.pidFile, "utf-8").trim();
          pid = parseInt(pidStr, 10);
          if (!isNaN(pid)) {
            pidIsOursAndAlive = isOursAndAlive(deps, pid);
          }
        } catch {
          // ignore
        }
      }

      // Get terminal pids
      const terminalPids = deps.listCrewPids();
      const allPids: number[] = [];

      if (pidIsOursAndAlive && pid !== null) {
        deps.killGroup(pid);
        unlinkSync(deps.pidFile);
        allPids.push(pid);
      }

      for (const tp of terminalPids) {
        deps.killPid(tp);
        allPids.push(tp);
      }

      if (allPids.length === 0) {
        throw new ControlError(409, "No crew process is running.");
      }

      return { ok: true, pids: allPids };
    },
  };
}

export function defaultControlDeps(repoRoot: string, defaults: { hours: number; budgetUsd: number }): ControlDeps {
  return {
    repoRoot,
    stopFile: join(repoRoot, "STOP"),
    pidFile: join(repoRoot, ".moonlighter", "crew.pid"),
    consoleDir: join(repoRoot, "runs"),
    defaults,
    spawnRun: (args: string[], logPath: string) => {
      const tsxCliPath = join(repoRoot, "node_modules", "tsx", "dist", "cli.mjs");
      if (!existsSync(tsxCliPath)) {
        throw new ControlError(409, "tsx is not installed. Run pnpm install.");
      }
      const mainPath = join(repoRoot, "apps", "crew", "src", "main.ts");
      const rest = args.length > 0 && args[0] === "crew" ? args.slice(1) : args;
      mkdirSync(dirname(logPath), { recursive: true });
      const fd = openSync(logPath, "a");
      try {
        const child = spawn(process.execPath, [tsxCliPath, mainPath, ...rest], {
          cwd: repoRoot,
          detached: true,
          stdio: ["ignore", fd, fd],
          env: process.env,
        });
        child.unref();
        const pid = child.pid;
        if (pid === undefined) throw new Error("Failed to spawn process");
        return { pid };
      } finally {
        closeSync(fd);
      }
    },
    isPidAlive: (pid: number) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    },
    readCmdline: (pid: number) => {
      try {
        const cmdlinePath = `/proc/${String(pid)}/cmdline`;
        if (!existsSync(cmdlinePath)) return null;
        const data = readFileSync(cmdlinePath, "utf-8");
        return data.replace(/\0/g, " ");
      } catch {
        return null;
      }
    },
    killGroup: (pid: number) => {
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        // ignore
      }
    },
    killPid: (pid: number) => {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // ignore
      }
    },
    listCrewPids: () => {
      const currentPid = process.pid;
      const pids: number[] = [];
      try {
        const procDir = "/proc";
        const entries = readdirSync(procDir, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isDirectory()) continue;
          const pidNum = parseInt(entry.name, 10);
          if (isNaN(pidNum) || pidNum === currentPid) continue;
          try {
            const cmdlinePath = join(procDir, entry.name, "cmdline");
            if (!existsSync(cmdlinePath)) continue;
            const data = readFileSync(cmdlinePath, "utf-8");
            const args = data.split("\0");
            // Check if cmdline contains "main.ts" or "apps/crew/src/main.ts" AND later "run"
            let foundMain = false;
            for (const arg of args) {
              if (arg.endsWith("main.ts") || arg.endsWith("apps/crew/src/main.ts")) {
                foundMain = true;
              } else if (arg === "run" && foundMain) {
                pids.push(pidNum);
                break;
              }
            }
          } catch {
            // skip this pid
          }
        }
      } catch {
        // ignore
      }
      return pids;
    },
    now: () => new Date(),
  };
}
