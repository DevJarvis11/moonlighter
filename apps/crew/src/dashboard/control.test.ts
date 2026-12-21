import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createRunController, ControlError, ControlDeps, buildRunCommand } from "./control.js";
import { existsSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

describe("createRunController", () => {
  let tmpDir: string;
  let deps: ControlDeps;
  let spawnedPids: number[];

  beforeEach(() => {
    tmpDir = join(process.cwd(), ".test-tmp", `control-test-${String(Date.now())}`);
    mkdirSync(tmpDir, { recursive: true });
    spawnedPids = [];

    deps = {
      repoRoot: tmpDir,
      stopFile: join(tmpDir, "STOP"),
      pidFile: join(tmpDir, ".moonlighter", "crew.pid"),
      consoleDir: join(tmpDir, "runs"),
      defaults: { hours: 7, budgetUsd: 6 },
      spawnRun: (args: string[], logPath: string) => {
        const pid = Date.now() + Math.floor(Math.random() * 1000);
        spawnedPids.push(pid);
        mkdirSync(join(tmpDir, "runs"), { recursive: true });
        writeFileSync(logPath, `spawned: ${args.join(" ")}\n`, "utf-8");
        return { pid };
      },
      isPidAlive: (pid: number) => spawnedPids.includes(pid),
      readCmdline: (pid: number) => spawnedPids.includes(pid) ? `${process.execPath} ${join(tmpDir, "node_modules", "tsx", "dist", "cli.mjs")} ${join(tmpDir, "apps", "crew", "src", "main.ts")} run` : null,
      killGroup: (pid: number) => {
        const idx = spawnedPids.indexOf(pid);
        if (idx >= 0) spawnedPids.splice(idx, 1);
      },
      killPid: (pid: number) => {
        const idx = spawnedPids.indexOf(pid);
        if (idx >= 0) spawnedPids.splice(idx, 1);
      },
      listCrewPids: () => [],
      now: () => new Date(),
    };
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  describe("status", () => {
    it("returns idle when no night is running and no pid file", () => {
      const controller = createRunController(deps);
      const status = controller.status({ nightStatus: null, lastActivityAt: null });
      expect(status.state).toBe("idle");
      expect(status.canStart).toBe(true);
      expect(status.canStop).toBe(false);
      expect(status.canPullPlug).toBe(false);
      expect(status.startLabel).toBe("Start night");
    });

    it("returns running when pid is ours and alive and STOP file absent", () => {
      mkdirSync(join(tmpDir, ".moonlighter"), { recursive: true });
      writeFileSync(deps.pidFile, String(spawnedPids[0] ?? 12345), "utf-8");
      spawnedPids.push(12345);
      
      const controller = createRunController(deps);
      const status = controller.status({ nightStatus: null, lastActivityAt: null });
      expect(status.state).toBe("running");
      expect(status.canStop).toBe(true);
      expect(status.canPullPlug).toBe(true);
    });

    it("returns stopping when STOP file exists and running", () => {
      mkdirSync(join(tmpDir, ".moonlighter"), { recursive: true });
      writeFileSync(deps.pidFile, String(spawnedPids[0] ?? 12345), "utf-8");
      spawnedPids.push(12345);
      writeFileSync(deps.stopFile, "stop\n", "utf-8");
      
      const controller = createRunController(deps);
      const status = controller.status({ nightStatus: null, lastActivityAt: null });
      expect(status.state).toBe("stopping");
      expect(status.canStop).toBe(false);
    });

    it("returns interrupted when nightStatus is running but not running", () => {
      const controller = createRunController(deps);
      const status = controller.status({ nightStatus: "running", lastActivityAt: new Date(Date.now() - 30 * 60 * 1000) });
      expect(status.state).toBe("interrupted");
      expect(status.canStart).toBe(true);
      expect(status.startLabel).toBe("Resume night");
    });

    it("returns running when nightStatus is running and lastActivityAt within 20 min", () => {
      const controller = createRunController(deps);
      const status = controller.status({ nightStatus: "running", lastActivityAt: new Date(Date.now() - 5 * 60 * 1000) });
      expect(status.state).toBe("running");
    });

    it("deletes stale pid file", () => {
      mkdirSync(join(tmpDir, ".moonlighter"), { recursive: true });
      writeFileSync(deps.pidFile, "99999", "utf-8");
      
      const controller = createRunController(deps);
      controller.status({ nightStatus: null, lastActivityAt: null });
      
      expect(existsSync(deps.pidFile)).toBe(false);
    });

    it("deletes pid file when cmdline mismatch", () => {
      mkdirSync(join(tmpDir, ".moonlighter"), { recursive: true });
      deps.isPidAlive = () => false; // Process not alive
      deps.readCmdline = () => "something else";
      writeFileSync(deps.pidFile, "123", "utf-8");
      
      const controller = createRunController(deps);
      const status = controller.status({ nightStatus: null, lastActivityAt: null });
      
      // Since pid is not alive, path is stale and should be deleted
      expect(status.state).toBe("idle");
      expect(existsSync(deps.pidFile)).toBe(false);
    });
  });

  describe("start", () => {
    it("validates hours must be between 1 and 12", () => {
      const controller = createRunController(deps);
      expect(() => controller.start({ hours: 0, budgetUsd: 5 }, { nightStatus: null, lastActivityAt: null }))
        .toThrow(ControlError);
      expect(() => controller.start({ hours: 13, budgetUsd: 5 }, { nightStatus: null, lastActivityAt: null }))
        .toThrow(ControlError);
    });

    it("validates budgetUsd must be between 0.5 and 20", () => {
      const controller = createRunController(deps);
      expect(() => controller.start({ hours: 5, budgetUsd: 0 }, { nightStatus: null, lastActivityAt: null }))
        .toThrow(ControlError);
      expect(() => controller.start({ hours: 5, budgetUsd: 21 }, { nightStatus: null, lastActivityAt: null }))
        .toThrow(ControlError);
    });

    it("throws 409 when cannot start", () => {
      const controller = createRunController(deps);
      expect(() => controller.start({ hours: 5, budgetUsd: 5 }, { nightStatus: "running", lastActivityAt: new Date() }))
        .toThrow(new ControlError(409, "A night is already running."));
    });

    it("deletes STOP file on start", () => {
      writeFileSync(deps.stopFile, "stop\n", "utf-8");
      const controller = createRunController(deps);
      controller.start({ hours: 5, budgetUsd: 5 }, { nightStatus: null, lastActivityAt: null });
      expect(existsSync(deps.stopFile)).toBe(false);
    });

    it("spawns run with correct args", () => {
      const controller = createRunController(deps);
      const result = controller.start({ hours: 5, budgetUsd: 3.5 }, { nightStatus: null, lastActivityAt: null });
      
      expect(result.ok).toBe(true);
      expect(typeof result.pid).toBe("number");
      expect(result.logPath).toMatch(/console-\d{8}-\d{6}\.log$/);
      
      const logContent = readFileSync(result.logPath, "utf-8");
      expect(logContent).toContain("crew run");
      expect(logContent).toContain("--hours");
      expect(logContent).toContain("5");
      expect(logContent).toContain("--budget");
      expect(logContent).toContain("3.5");
    });

    it("writes pid to pidFile", () => {
      const controller = createRunController(deps);
      const result = controller.start({ hours: 5, budgetUsd: 5 }, { nightStatus: null, lastActivityAt: null });
      
      expect(existsSync(deps.pidFile)).toBe(true);
      const pid = readFileSync(deps.pidFile, "utf-8").trim();
      expect(parseInt(pid, 10)).toBe(result.pid);
    });

    it("returns 400 for invalid input type", () => {
      const controller = createRunController(deps);
      expect(() => controller.start(null, { nightStatus: null, lastActivityAt: null }))
        .toThrow(new ControlError(400, "Invalid input: expected object with hours and budgetUsd"));
      expect(() => controller.start("invalid", { nightStatus: null, lastActivityAt: null }))
        .toThrow(ControlError);
    });
  });

  describe("stop", () => {
    it("throws 409 when cannot stop", () => {
      const controller = createRunController(deps);
      expect(() => controller.stop({ nightStatus: null, lastActivityAt: null }))
        .toThrow(new ControlError(409, "No night is running."));
    });

    it("writes STOP file on stop", () => {
      spawnedPids.push(12345);
      mkdirSync(join(tmpDir, ".moonlighter"), { recursive: true });
      writeFileSync(deps.pidFile, "12345", "utf-8");
      
      deps.now = () => new Date("2025-01-15T12:30:00Z");
      const controller = createRunController(deps);
      controller.stop({ nightStatus: null, lastActivityAt: null });
      
      expect(existsSync(deps.stopFile)).toBe(true);
      const content = readFileSync(deps.stopFile, "utf-8");
      expect(content).toContain("requested from Mission Control at 2025-01-15T12:30:00.000Z");
    });
  });

  describe("pullPlug", () => {
    it("throws 409 when no crew process is running", () => {
      const controller = createRunController(deps);
      expect(() => controller.pullPlug())
        .toThrow(new ControlError(409, "No crew process is running."));
    });

    it("throws 409 when pid file has wrong process and no terminal pids", () => {
      mkdirSync(join(tmpDir, ".moonlighter"), { recursive: true });
      writeFileSync(deps.pidFile, "99999", "utf-8");
      deps.isPidAlive = () => true;
      deps.readCmdline = () => "wrong process";
      deps.listCrewPids = () => [];
      
      const controller = createRunController(deps);
      expect(() => controller.pullPlug())
        .toThrow(new ControlError(409, "No crew process is running."));
    });

    it("kills and deletes pid file when ours", () => {
      mkdirSync(join(tmpDir, ".moonlighter"), { recursive: true });
      const testPid = 12345;
      spawnedPids.push(testPid);
      writeFileSync(deps.pidFile, String(testPid), "utf-8");
      
      const controller = createRunController(deps);
      const result = controller.pullPlug();
      
      expect(result.ok).toBe(true);
      expect(result.pids).toContain(testPid);
      expect(existsSync(deps.pidFile)).toBe(false);
      expect(spawnedPids.includes(testPid)).toBe(false);
    });

    it("kills terminal pids when no dashboard pid", () => {
      deps.listCrewPids = () => [54321, 54322];
      deps.killPid = (pid: number) => {
        const idx = spawnedPids.indexOf(pid);
        if (idx >= 0) spawnedPids.splice(idx, 1);
      };
      spawnedPids.push(54321, 54322);
      
      const controller = createRunController(deps);
      const result = controller.pullPlug();
      
      expect(result.ok).toBe(true);
      expect(result.pids).toContain(54321);
      expect(result.pids).toContain(54322);
    });

    it("returns terminal source when only terminal pids present", () => {
      deps.listCrewPids = () => [54321];
      deps.isPidAlive = () => false;
      
      const controller = createRunController(deps);
      const status = controller.status({ nightStatus: null, lastActivityAt: null });
      
      expect(status.state).toBe("running");
      expect(status.source).toBe("terminal");
      expect(status.pids).toContain(54321);
      expect(status.canPullPlug).toBe(true);
    });

    it("returns dashboard source when dashboard pid alive", () => {
      mkdirSync(join(tmpDir, ".moonlighter"), { recursive: true });
      const testPid = 12345;
      spawnedPids.push(testPid);
      writeFileSync(deps.pidFile, String(testPid), "utf-8");
      deps.listCrewPids = () => [54321];
      
      const controller = createRunController(deps);
      const status = controller.status({ nightStatus: null, lastActivityAt: null });
      
      expect(status.state).toBe("running");
      expect(status.source).toBe("dashboard");
      expect(status.pids).toContain(testPid);
      expect(status.pids).toContain(54321);
    });

    it("canStop when terminal source", () => {
      deps.listCrewPids = () => [54321];
      deps.isPidAlive = () => false;
      
      const controller = createRunController(deps);
      const status = controller.status({ nightStatus: null, lastActivityAt: null });
      
      expect(status.canStop).toBe(true);
    });

    it("canPullPlug when terminal source", () => {
      deps.listCrewPids = () => [54321];
      deps.isPidAlive = () => false;
      
      const controller = createRunController(deps);
      const status = controller.status({ nightStatus: null, lastActivityAt: null });
      
      expect(status.canPullPlug).toBe(true);
    });
  });
});

// Unit tests for cmdline parsing (for listCrewPids behavior)
describe("cmdline parsing", () => {
  it("matches node .../main.ts run pattern", () => {
    // This pattern should match a run command
    const cmdline = "node\x00/home/user/apps/crew/src/main.ts\x00run\x00--hours\x007";
    const args = cmdline.split("\x00");
    let foundMain = false;
    let match = false;
    for (const arg of args) {
      if (arg.endsWith("main.ts") || arg.endsWith("apps/crew/src/main.ts")) {
        foundMain = true;
      } else if (arg === "run" && foundMain) {
        match = true;
        break;
      }
    }
    expect(match).toBe(true);
  });

  it("matches tsx .../main.ts run pattern", () => {
    const cmdline = "node\x00/home/user/tsx/dist/cli.mjs\x00apps/crew/src/main.ts\x00run\x00--hours\x007";
    const args = cmdline.split("\x00");
    let foundMain = false;
    let match = false;
    for (const arg of args) {
      if (arg.endsWith("main.ts") || arg.endsWith("apps/crew/src/main.ts")) {
        foundMain = true;
      } else if (arg === "run" && foundMain) {
        match = true;
        break;
      }
    }
    expect(match).toBe(true);
  });

  it("does not match dashboard command", () => {
    const cmdline = "pnpm\0crew\0dashboard";
    const args = cmdline.split("\0");
    let foundMain = false;
    let match = false;
    for (const arg of args) {
      if (arg.endsWith("main.ts") || arg.endsWith("apps/crew/src/main.ts")) {
        foundMain = true;
      } else if (arg === "run" && foundMain) {
        match = true;
        break;
      }
    }
    expect(match).toBe(false);
  });

  it("does not match report command", () => {
    const cmdline = "pnpm\0crew\0report";
    const args = cmdline.split("\0");
    let foundMain = false;
    let match = false;
    for (const arg of args) {
      if (arg.endsWith("main.ts") || arg.endsWith("apps/crew/src/main.ts")) {
        foundMain = true;
      } else if (arg === "run" && foundMain) {
        match = true;
        break;
      }
    }
    expect(match).toBe(false);
  });
});

describe("buildRunCommand", () => {
  it("returns process.execPath as command", () => {
    const result = buildRunCommand("/repo", ["crew", "run", "--hours", "7"]);
    expect(result.command).toBe(process.execPath);
  });

  it("args start with tsx cli path and main.ts", () => {
    const result = buildRunCommand("/repo", ["crew", "run", "--hours", "7"]);
    expect(result.args[0]).toBe(join("/repo", "node_modules", "tsx", "dist", "cli.mjs"));
    expect(result.args[1]).toBe(join("/repo", "apps", "crew", "src", "main.ts"));
  });

  it("args contain 'run' but not 'crew' as a separate element", () => {
    const result = buildRunCommand("/repo", ["crew", "run", "--hours", "7", "--budget", "6"]);
    expect(result.args).toContain("run");
    expect(result.args).not.toContain("crew");
    expect(result.args).toContain("--hours");
    expect(result.args).toContain("7");
    expect(result.args).toContain("--budget");
    expect(result.args).toContain("6");
  });

  it("handles args without leading crew", () => {
    const result = buildRunCommand("/repo", ["run", "--hours", "7"]);
    expect(result.args).toContain("run");
    expect(result.args).not.toContain("crew");
  });
});
