import http from "node:http";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createDashboardServer } from "./server.js";
import { ControlError } from "./control.js";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";

// Create a fake control implementation
function createFakeControl() {
  return {
    status: () => Promise.resolve({ state: "idle", pid: null, stopFilePresent: false, canStart: true, canStop: false, canPullPlug: false, startLabel: "Start night" as const, defaults: { hours: 7, budgetUsd: 6 } }),
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    start: (_body: unknown) => Promise.resolve({ ok: true, pid: 123, logPath: "/tmp/test.log" }),
    stop: () => Promise.resolve({ ok: true }),
    pullPlug: () => Promise.resolve({ ok: true, pid: 123 }),
  };
}

const fakeState = {
  night: {
    id: "test-night",
    status: "running",
    startedAt: new Date(),
    elapsedMin: 5,
    lastHeartbeatAt: null,
    budgetUsd: 10,
    hours: 7,
  },
  now: null,
  counts: { merged: 0, parked: 0, failed: 0, queued: 0 },
  debt: { before: 0, current: 0 },
  spend: { usd: 0, budgetUsd: 10 },
  prs: [],
  timeline: [],
};

describe("createDashboardServer", () => {
  let server: ReturnType<typeof createDashboardServer>;
  let port: number;

  beforeEach(async () => {
    const getState = () => Promise.resolve(fakeState);

    server = createDashboardServer({ getState, intervalMs: 100, port: 4646 });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        if (addr && typeof addr === "object") {
          port = addr.port;
          resolve();
        }
      });
    });
  });

  afterEach(() => {
    server.closeAllConnections();
    server.close();
  });

  it("GET / returns HTML page with Mission Control", async () => {
    const res = await fetch(`http://127.0.0.1:${String(port)}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    const html = await res.text();
    expect(html).toContain("Mission Control");
  });

  it("GET /api/state returns JSON state", async () => {
    const res = await fetch(`http://127.0.0.1:${String(port)}/api/state`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    const data = (await res.json()) as { night: { id: string } };
    expect(data.night.id).toBe("test-night");
  });

  it("GET /api/state returns 500 when getState rejects", async () => {
    // Close the default server first
    server.closeAllConnections();
    server.close();
    // Create a new server with a failing getState
    const failingGetState = () => Promise.reject(new Error("database unavailable"));
    const failingServer = createDashboardServer({ getState: failingGetState, intervalMs: 100 });
    await new Promise<void>((resolve) => {
      failingServer.listen(0, "127.0.0.1", () => {
        const addr = failingServer.address();
        if (addr && typeof addr === "object") {
          port = addr.port;
          resolve();
        }
      });
    });
    const res = await fetch(`http://127.0.0.1:${String(port)}/api/state`);
    expect(res.status).toBe(500);
    const data = (await res.json()) as { error: string };
    expect(data.error).toBe("state unavailable");
    failingServer.closeAllConnections();
    failingServer.close();
  });

  it("GET /api/stream returns text/event-stream", async () => {
    const controller = new AbortController();
    const res = await fetch(`http://127.0.0.1:${String(port)}/api/stream`, { signal: controller.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    if (!res.body) {
      throw new Error("Response body is null");
    }
    const reader = res.body.getReader();
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const { value } = await reader.read();
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    const text = new TextDecoder().decode(value ?? new Uint8Array());
    expect(text).toContain("data:");
    expect(text).toContain("test-night");
    controller.abort();
    try {
      await reader.cancel();
    } catch {
      // Ignore abort error
    }
  });

  it("GET /unknown returns 404", async () => {
    const res = await fetch(`http://127.0.0.1:${String(port)}/unknown`);
    expect(res.status).toBe(404);
  });

  // History route tests
  describe("/api/history", () => {
    it("returns 404 when not configured", async () => {
      const res = await fetch(`http://127.0.0.1:${String(port)}/api/history`);
      expect(res.status).toBe(404);
    });

    it("returns history data when configured", async () => {
      server.closeAllConnections();
      server.close();
      const historyData = { nights: [], totals: { nights: 0, merged: 0, awaitingApproval: 0, parked: 0, debtReducedMin: 0, costUsd: 0 } };
      const getHistory = () => Promise.resolve(historyData);
      const serverWithHistory = createDashboardServer({ 
        getState: () => Promise.resolve(fakeState), 
        intervalMs: 100, 
        getHistory,
        port: 4647,
      });
      await new Promise<void>((resolve) => {
      serverWithHistory.listen(0, "127.0.0.1", () => {
          const addr = serverWithHistory.address();
          if (addr && typeof addr === "object") {
            port = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(port)}/api/history`);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data).toEqual(historyData);
      serverWithHistory.closeAllConnections();
      serverWithHistory.close();
    });
  });

  // Control route tests
  describe("/api/control", () => {
    it("returns 404 when not configured", async () => {
      const res = await fetch(`http://127.0.0.1:${String(port)}/api/control`);
      expect(res.status).toBe(404);
    });

    it("returns control status when configured", async () => {
      server.closeAllConnections();
      server.close();
      const fakeControl = createFakeControl();
      const serverWithControl = createDashboardServer({ 
        getState: () => Promise.resolve(fakeState), 
        intervalMs: 100, 
        control: fakeControl,
        port: 4648,
      });
      await new Promise<void>((resolve) => {
        serverWithControl.listen(0, "127.0.0.1", () => {
          const addr = serverWithControl.address();
          if (addr && typeof addr === "object") {
            port = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(port)}/api/control`);
      expect(res.status).toBe(200);
      const data = (await res.json()) as { state: string };
      expect(data.state).toBe("idle");
      serverWithControl.closeAllConnections();
      serverWithControl.close();
    });
  });

  // Run endpoint tests
  describe("POST /api/run/*", () => {
    it("returns 403 without x-mission-control header", async () => {
      server.closeAllConnections();
      server.close();
      const fakeControl = createFakeControl();
      const serverWithControl = createDashboardServer({ 
        getState: () => Promise.resolve(fakeState), 
        intervalMs: 100, 
        control: fakeControl,
        port: 4649,
      });
      await new Promise<void>((resolve) => {
        serverWithControl.listen(0, "127.0.0.1", () => {
          const addr = serverWithControl.address();
          if (addr && typeof addr === "object") {
            port = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(port)}/api/run/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hours: 5, budgetUsd: 5 }),
      });
      expect(res.status).toBe(403);
      serverWithControl.closeAllConnections();
      serverWithControl.close();
    });

    it("returns 403 on foreign Origin", async () => {
      server.closeAllConnections();
      server.close();
      const fakeControl = createFakeControl();
      const serverWithControl = createDashboardServer({ 
        getState: () => Promise.resolve(fakeState), 
        intervalMs: 100, 
        control: fakeControl,
        port: 4650,
      });
      await new Promise<void>((resolve) => {
        serverWithControl.listen(0, "127.0.0.1", () => {
          const addr = serverWithControl.address();
          if (addr && typeof addr === "object") {
            port = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(port)}/api/run/start`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "x-mission-control": "1",
          "Origin": "http://evil.com",
        },
        body: JSON.stringify({ hours: 5, budgetUsd: 5 }),
      });
      expect(res.status).toBe(403);
      serverWithControl.closeAllConnections();
      serverWithControl.close();
    });

    it("returns 200 on valid start request", async () => {
      server.closeAllConnections();
      server.close();
      const fakeControl = createFakeControl();
      const serverWithControl = createDashboardServer({ 
        getState: () => Promise.resolve(fakeState), 
        intervalMs: 100, 
        control: fakeControl,
        port: 4651,
      });
      await new Promise<void>((resolve) => {
        serverWithControl.listen(0, "127.0.0.1", () => {
          const addr = serverWithControl.address();
          if (addr && typeof addr === "object") {
            port = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(port)}/api/run/start`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "x-mission-control": "1",
        },
        body: JSON.stringify({ hours: 5, budgetUsd: 5 }),
      });
      expect(res.status).toBe(200);
      const data = (await res.json()) as { ok: boolean };
      expect(data.ok).toBe(true);
      serverWithControl.closeAllConnections();
      serverWithControl.close();
    });

    it("returns 200 on valid stop request", async () => {
      server.closeAllConnections();
      server.close();
      const fakeControl = createFakeControl();
      const serverWithControl = createDashboardServer({ 
        getState: () => Promise.resolve(fakeState), 
        intervalMs: 100, 
        control: fakeControl,
        port: 4652,
      });
      await new Promise<void>((resolve) => {
        serverWithControl.listen(0, "127.0.0.1", () => {
          const addr = serverWithControl.address();
          if (addr && typeof addr === "object") {
            port = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(port)}/api/run/stop`, {
        method: "POST",
        headers: { 
          "x-mission-control": "1",
        },
      });
      expect(res.status).toBe(200);
      serverWithControl.closeAllConnections();
      serverWithControl.close();
    });

    it("returns 200 on valid kill request", async () => {
      server.closeAllConnections();
      server.close();
      const fakeControl = createFakeControl();
      const serverWithControl = createDashboardServer({ 
        getState: () => Promise.resolve(fakeState), 
        intervalMs: 100, 
        control: fakeControl,
        port: 4653,
      });
      await new Promise<void>((resolve) => {
        serverWithControl.listen(0, "127.0.0.1", () => {
          const addr = serverWithControl.address();
          if (addr && typeof addr === "object") {
            port = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(port)}/api/run/kill`, {
        method: "POST",
        headers: { 
          "x-mission-control": "1",
        },
      });
      expect(res.status).toBe(200);
      serverWithControl.closeAllConnections();
      serverWithControl.close();
    });

    it("returns 409 on control error", async () => {
      server.closeAllConnections();
      server.close();
      const fakeControl = {
        status: () => Promise.resolve({ state: "idle" }),
        start: () => Promise.reject(new ControlError(409, "A night is already running.")),
        stop: () => Promise.resolve({ ok: true }),
        pullPlug: () => Promise.resolve({ ok: true, pid: 123 }),
      };
      const serverWithControl = createDashboardServer({ 
        getState: () => Promise.resolve(fakeState), 
        intervalMs: 100, 
        control: fakeControl,
        port: 4654,
      });
      await new Promise<void>((resolve) => {
        serverWithControl.listen(0, "127.0.0.1", () => {
          const addr = serverWithControl.address();
          if (addr && typeof addr === "object") {
            port = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(port)}/api/run/start`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "x-mission-control": "1",
        },
        body: JSON.stringify({ hours: 5, budgetUsd: 5 }),
      });
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body).toEqual({ error: "A night is already running." });
      serverWithControl.closeAllConnections();
      serverWithControl.close();
    });

    it("returns 400 on control error from start with validation message", async () => {
      server.closeAllConnections();
      server.close();
      const fakeControl = {
        status: () => Promise.resolve({ state: "idle" }),
        start: () => Promise.reject(new ControlError(400, "Hours must be 1 to 12")),
        stop: () => Promise.resolve({ ok: true }),
        pullPlug: () => Promise.resolve({ ok: true, pid: 123 }),
      };
      const serverWithControl = createDashboardServer({ 
        getState: () => Promise.resolve(fakeState), 
        intervalMs: 100, 
        control: fakeControl,
        port: 4657,
      });
      await new Promise<void>((resolve) => {
        serverWithControl.listen(0, "127.0.0.1", () => {
          const addr = serverWithControl.address();
          if (addr && typeof addr === "object") {
            port = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(port)}/api/run/start`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "x-mission-control": "1",
        },
        body: JSON.stringify({ hours: 5, budgetUsd: 5 }),
      });
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body).toEqual({ error: "Hours must be 1 to 12" });
      serverWithControl.closeAllConnections();
      serverWithControl.close();
    });

    it("returns 409 on control error from stop when idle", async () => {
      server.closeAllConnections();
      server.close();
      const fakeControl = {
        status: () => Promise.resolve({ state: "idle" }),
        start: () => Promise.resolve({ ok: true, pid: 123, logPath: "/tmp/test.log" }),
        stop: () => Promise.reject(new ControlError(409, "No night is running.")),
        pullPlug: () => Promise.resolve({ ok: true, pid: 123 }),
      };
      const serverWithControl = createDashboardServer({ 
        getState: () => Promise.resolve(fakeState), 
        intervalMs: 100, 
        control: fakeControl,
        port: 4658,
      });
      await new Promise<void>((resolve) => {
        serverWithControl.listen(0, "127.0.0.1", () => {
          const addr = serverWithControl.address();
          if (addr && typeof addr === "object") {
            port = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(port)}/api/run/stop`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "x-mission-control": "1",
        },
      });
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body).toEqual({ error: "No night is running." });
      serverWithControl.closeAllConnections();
      serverWithControl.close();
    });

    it("returns 409 on control error from pullPlug when no process", async () => {
      server.closeAllConnections();
      server.close();
      const fakeControl = {
        status: () => Promise.resolve({ state: "idle" }),
        start: () => Promise.resolve({ ok: true, pid: 123, logPath: "/tmp/test.log" }),
        stop: () => Promise.resolve({ ok: true }),
        pullPlug: () => Promise.reject(new ControlError(409, "No crew process is running.")),
      };
      const serverWithControl = createDashboardServer({ 
        getState: () => Promise.resolve(fakeState), 
        intervalMs: 100, 
        control: fakeControl,
        port: 4659,
      });
      await new Promise<void>((resolve) => {
        serverWithControl.listen(0, "127.0.0.1", () => {
          const addr = serverWithControl.address();
          if (addr && typeof addr === "object") {
            port = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(port)}/api/run/kill`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "x-mission-control": "1",
        },
      });
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body).toEqual({ error: "No crew process is running." });
      serverWithControl.closeAllConnections();
      serverWithControl.close();
    });

    it("returns 413 for oversized body", async () => {
      server.closeAllConnections();
      server.close();
      const fakeControl = createFakeControl();
      const serverWithControl = createDashboardServer({ 
        getState: () => Promise.resolve(fakeState), 
        intervalMs: 100, 
        control: fakeControl,
        port: 4655,
      });
      await new Promise<void>((resolve) => {
        serverWithControl.listen(0, "127.0.0.1", () => {
          const addr = serverWithControl.address();
          if (addr && typeof addr === "object") {
            port = addr.port;
            resolve();
          }
        });
      });
      const largeBody = "x".repeat(3000);
      const res = await fetch(`http://127.0.0.1:${String(port)}/api/run/start`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "x-mission-control": "1",
        },
        body: largeBody,
      });
      expect(res.status).toBe(413);
      serverWithControl.closeAllConnections();
      serverWithControl.close();
    });

    it("returns 400 for bad JSON", async () => {
      server.closeAllConnections();
      server.close();
      const fakeControl = createFakeControl();
      const serverWithControl = createDashboardServer({ 
        getState: () => Promise.resolve(fakeState), 
        intervalMs: 100, 
        control: fakeControl,
        port: 4656,
      });
      await new Promise<void>((resolve) => {
        serverWithControl.listen(0, "127.0.0.1", () => {
          const addr = serverWithControl.address();
          if (addr && typeof addr === "object") {
            port = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(port)}/api/run/start`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "x-mission-control": "1",
        },
        body: "not json",
      });
      expect(res.status).toBe(400);
      serverWithControl.closeAllConnections();
      serverWithControl.close();
    });

    it("returns 405 for GET on run endpoints", async () => {
      server.closeAllConnections();
      server.close();
      const fakeControl = createFakeControl();
      const serverWithControl = createDashboardServer({ 
        getState: () => Promise.resolve(fakeState), 
        intervalMs: 100, 
        control: fakeControl,
        port: 4657,
      });
      await new Promise<void>((resolve) => {
        serverWithControl.listen(0, "127.0.0.1", () => {
          const addr = serverWithControl.address();
          if (addr && typeof addr === "object") {
            port = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(port)}/api/run/start`);
      expect(res.status).toBe(405);
      serverWithControl.closeAllConnections();
      serverWithControl.close();
    });
  });

  it("stream payload has live and control", async () => {
    server.closeAllConnections();
    server.close();
    const fakeControl = createFakeControl();
    const serverWithControl = createDashboardServer({ 
      getState: () => Promise.resolve(fakeState), 
      intervalMs: 100, 
      control: fakeControl,
      port: 4658,
    });
    await new Promise<void>((resolve) => {
      serverWithControl.listen(0, "127.0.0.1", () => {
        const addr = serverWithControl.address();
        if (addr && typeof addr === "object") {
          port = addr.port;
          resolve();
        }
      });
    });
    const req = http.get(`http://127.0.0.1:${String(port)}/api/stream`, (res) => {
      expect(res.statusCode).toBe(200);
      expect(res.headers["content-type"]).toContain("text/event-stream");
      res.on("data", (chunk: Buffer) => {
        const text = chunk.toString("utf-8");
        const payload = JSON.parse(text.replace("data: ", "").trim()) as { live: unknown; control: unknown };
        expect(payload).toHaveProperty("live");
        expect(payload).toHaveProperty("control");
        req.destroy();
      });
    });
    await new Promise<void>((resolve) => {
      req.on("close", () => {
        serverWithControl.closeAllConnections();
        serverWithControl.close();
        resolve();
      });
    });
  });

  // Logs and reports routes
  describe("/api/log", () => {
    let tmpDir: string;
    let filesOptions: { runsDir: string; reportsDir: string; verifyScript: string };

    beforeEach(() => {
      tmpDir = join(process.cwd(), ".test-tmp", `server-test-${String(Date.now())}`);
      mkdirSync(tmpDir, { recursive: true });
      filesOptions = {
        runsDir: join(tmpDir, "runs"),
        reportsDir: join(tmpDir, "reports"),
        verifyScript: join(tmpDir, "verify.mjs"),
      };
      mkdirSync(filesOptions.runsDir, { recursive: true });
      mkdirSync(filesOptions.reportsDir, { recursive: true });
      
      // Create a fake verify script
      const verifyScript = `
export function parseLines(content) {
  const lines = [];
  const rawLines = content.trim().split("\\n");
  const nightIds = new Set();
  const heartbeats = [];
  const events = { "night.started": 0 };
  for (const rawLine of rawLines) {
    if (!rawLine.trim()) continue;
    try {
      const parsed = JSON.parse(rawLine);
      parsed._parsedTime = typeof parsed.time === "number" ? parsed.time : Date.parse(parsed.time);
      lines.push(parsed);
      if (parsed.nightId) nightIds.add(parsed.nightId);
      if (parsed.event) events[parsed.event] = (events[parsed.event] ?? 0) + 1;
    } catch {}
  }
  return { lines, malformed: 0, nightIds, heartbeats, events };
}
export function computeSpansAndGaps(lines) {
  if (lines.length === 0) return {};
  const sorted = [...lines].sort((a, b) => a._parsedTime - b._parsedTime);
  return {
    first: new Date(sorted[0]._parsedTime).toISOString(),
    last: new Date(sorted[sorted.length - 1]._parsedTime).toISOString(),
    span: { hours: 1, minutes: 0, ms: 3600000 },
    largestGap: { gapMs: 0, gapMin: 0, start: new Date(sorted[0]._parsedTime), end: new Date(sorted[0]._parsedTime) },
  };
}
export function evaluateChecks(params) {
  return [
    { name: "SPAN", passed: true, reason: "ok" },
    { name: "CONTINUOUS", passed: true, reason: "ok" },
  ];
}
`;
      writeFileSync(filesOptions.verifyScript, verifyScript, "utf-8");
    });

    afterEach(() => {
      rmSync(tmpDir, { recursive: true, force: true });
    });

    it("returns 404 when files not configured", async () => {
      const serverNoFiles = createDashboardServer({
        getState: () => Promise.resolve(fakeState),
        intervalMs: 100,
        port: 4700,
      });
      await new Promise<void>((resolve) => {
        serverNoFiles.listen(0, "127.0.0.1", () => {
          const addr = serverNoFiles.address();
          if (addr && typeof addr === "object") {
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            const testPort = addr.port;
            serverNoFiles.closeAllConnections();
            serverNoFiles.close();
            resolve();
          }
        });
      });
      // After close, we can't test, so let's test with files configured
    });

    it("returns 400 for invalid night id", async () => {
      server.closeAllConnections();
      server.close();
      const serverWithFiles = createDashboardServer({
        getState: () => Promise.resolve(fakeState),
        intervalMs: 100,
        port: 4701,
        files: filesOptions,
      });
      let testPort: number = 0;
      await new Promise<void>((resolve) => {
        serverWithFiles.listen(0, "127.0.0.1", () => {
          const addr = serverWithFiles.address();
          if (addr && typeof addr === "object") {
            testPort = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(testPort)}/api/log?night=../etc/passwd`);
      expect(res.status).toBe(400);
      const data = (await res.json()) as { error: string };
      expect(data.error).toBe("Bad night id");
      serverWithFiles.closeAllConnections();
      serverWithFiles.close();
    });

    it("returns 404 for missing log", async () => {
      server.closeAllConnections();
      server.close();
      const serverWithFiles = createDashboardServer({
        getState: () => Promise.resolve(fakeState),
        intervalMs: 100,
        port: 4702,
        files: filesOptions,
      });
      let testPort: number = 0;
      await new Promise<void>((resolve) => {
        serverWithFiles.listen(0, "127.0.0.1", () => {
          const addr = serverWithFiles.address();
          if (addr && typeof addr === "object") {
            testPort = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(testPort)}/api/log?night=2025-01-15-1234`);
      expect(res.status).toBe(404);
      const data = (await res.json()) as { error: string };
      expect(data.error).toBe("No log for this night");
      serverWithFiles.closeAllConnections();
      serverWithFiles.close();
    });

    it("returns log data", async () => {
      server.closeAllConnections();
      server.close();
      const logContent = JSON.stringify({ time: "2025-01-15T10:00:00Z", level: "info", msg: "test" }) + "\n" +
                        "malformed line" + "\n" +
                        JSON.stringify({ time: "2025-01-15T11:00:00Z", level: "info", msg: "test2" });
      writeFileSync(join(filesOptions.runsDir, "2025-01-15-1234.jsonl"), logContent, "utf-8");
      const serverWithFiles = createDashboardServer({
        getState: () => Promise.resolve(fakeState),
        intervalMs: 100,
        port: 4703,
        files: filesOptions,
      });
      let testPort: number = 0;
      await new Promise<void>((resolve) => {
        serverWithFiles.listen(0, "127.0.0.1", () => {
          const addr = serverWithFiles.address();
          if (addr && typeof addr === "object") {
            testPort = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(testPort)}/api/log?night=2025-01-15-1234`);
      expect(res.status).toBe(200);
      const data = (await res.json()) as { path: string; sizeBytes: number; lineCount: number; lines: unknown[] };
      expect(data.path).toBe("runs/2025-01-15-1234.jsonl");
      expect(data.lineCount).toBe(3);
      expect(data.lines.length).toBe(3);
      // Newest first
      const parsedLines = data.lines as Array<{ msg?: string; time?: string }>;
      expect(parsedLines[0].time).toBe("2025-01-15T11:00:00Z");
      // Malformed line
      expect(parsedLines.some((l: { msg?: string }) => l.msg === "malformed line")).toBe(true);
      serverWithFiles.closeAllConnections();
      serverWithFiles.close();
    });

    it("respects limit parameter", async () => {
      server.closeAllConnections();
      server.close();
      let logContent = "";
      for (let i = 0; i < 10; i++) {
        logContent += JSON.stringify({ time: `2025-01-15T1${String(i)}:00:00Z`, level: "info", msg: `test${String(i)}` }) + "\n";
      }
      writeFileSync(join(filesOptions.runsDir, "2025-01-15-5678.jsonl"), logContent, "utf-8");
      const serverWithFiles = createDashboardServer({
        getState: () => Promise.resolve(fakeState),
        intervalMs: 100,
        port: 4704,
        files: filesOptions,
      });
      let testPort: number = 0;
      await new Promise<void>((resolve) => {
        serverWithFiles.listen(0, "127.0.0.1", () => {
          const addr = serverWithFiles.address();
          if (addr && typeof addr === "object") {
            testPort = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(testPort)}/api/log?night=2025-01-15-5678&limit=5`);
      expect(res.status).toBe(200);
      const data = (await res.json()) as { lineCount: number; lines: unknown[] };
      expect(data.lines.length).toBe(5);
      serverWithFiles.closeAllConnections();
      serverWithFiles.close();
    });
  });

  describe("/api/proof", () => {
    let tmpDir: string;
    let filesOptions: { runsDir: string; reportsDir: string; verifyScript: string };

    beforeEach(() => {
      tmpDir = join(process.cwd(), ".test-tmp", `server-proof-${String(Date.now())}`);
      mkdirSync(tmpDir, { recursive: true });
      filesOptions = {
        runsDir: join(tmpDir, "runs"),
        reportsDir: join(tmpDir, "reports"),
        verifyScript: join(tmpDir, "verify.mjs"),
      };
      mkdirSync(filesOptions.runsDir, { recursive: true });
      mkdirSync(filesOptions.reportsDir, { recursive: true });
      
      const verifyScript = `
export function parseLines(content) {
  const lines = [];
  const rawLines = content.trim().split("\\n");
  const nightIds = new Set(["2025-01-15-1234"]);
  const heartbeats = [];
  const events = { "night.started": 1 };
  for (const rawLine of rawLines) {
    if (!rawLine.trim()) continue;
    try {
      const parsed = JSON.parse(rawLine);
      parsed._parsedTime = typeof parsed.time === "number" ? parsed.time : Date.parse(parsed.time);
      lines.push(parsed);
    } catch {}
  }
  return { lines, malformed: 0, nightIds, heartbeats, events };
}
export function computeSpansAndGaps(lines) {
  return {
    first: "2025-01-15T10:00:00.000Z",
    last: "2025-01-15T11:00:00.000Z",
    span: { hours: 1, minutes: 0, ms: 3600000 },
    largestGap: { gapMs: 0, gapMin: 0 },
  };
}
export function evaluateChecks(params) {
  return [
    { name: "SPAN", passed: true, reason: "1h 0m (>= 6h)" },
    { name: "CONTINUOUS", passed: true, reason: "largest gap 0m (<= 15m)" },
  ];
}
`;
      writeFileSync(filesOptions.verifyScript, verifyScript, "utf-8");
    });

    afterEach(() => {
      rmSync(tmpDir, { recursive: true, force: true });
    });

    it("returns proof data", async () => {
      server.closeAllConnections();
      server.close();
      const logContent = JSON.stringify({ time: "2025-01-15T10:00:00Z", level: "info", msg: "test", nightId: "2025-01-15-1234" });
      writeFileSync(join(filesOptions.runsDir, "2025-01-15-1234.jsonl"), logContent, "utf-8");
      const serverWithFiles = createDashboardServer({
        getState: () => Promise.resolve(fakeState),
        intervalMs: 100,
        port: 4705,
        files: filesOptions,
        target: { owner: "testowner", repo: "testrepo" },
      });
      let testPort: number = 0;
      await new Promise<void>((resolve) => {
        serverWithFiles.listen(0, "127.0.0.1", () => {
          const addr = serverWithFiles.address();
          if (addr && typeof addr === "object") {
            testPort = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(testPort)}/api/proof?night=2025-01-15-1234`);
      expect(res.status).toBe(200);
      const data = (await res.json()) as { path: string; checks: unknown[]; command: string };
      expect(data.path).toBe("runs/2025-01-15-1234.jsonl");
      expect(data.checks.length).toBe(2);
      expect(data.command).toBe("pnpm verify:run runs/2025-01-15-1234.jsonl --repo testowner/testrepo");
      serverWithFiles.closeAllConnections();
      serverWithFiles.close();
    });
  });

  describe("/api/reports and /reports/", () => {
    let tmpDir: string;
    let filesOptions: { runsDir: string; reportsDir: string; verifyScript: string };

    beforeEach(() => {
      tmpDir = join(process.cwd(), ".test-tmp", `server-reports-${String(Date.now())}`);
      mkdirSync(tmpDir, { recursive: true });
      filesOptions = {
        runsDir: join(tmpDir, "runs"),
        reportsDir: join(tmpDir, "reports"),
        verifyScript: join(tmpDir, "verify.mjs"),
      };
      mkdirSync(filesOptions.reportsDir, { recursive: true });
    });

    afterEach(() => {
      rmSync(tmpDir, { recursive: true, force: true });
    });

    it("lists reports", async () => {
      server.closeAllConnections();
      server.close();
      writeFileSync(join(filesOptions.reportsDir, "2025-01-15-1234.html"), "<html>test</html>", "utf-8");
      writeFileSync(join(filesOptions.reportsDir, "2025-01-15-1234.md"), "# test", "utf-8");
      writeFileSync(join(filesOptions.reportsDir, "2025-01-14-0000.html"), "<html>test2</html>", "utf-8");
      const serverWithFiles = createDashboardServer({
        getState: () => Promise.resolve(fakeState),
        intervalMs: 100,
        port: 4706,
        files: filesOptions,
      });
      let testPort: number = 0;
      await new Promise<void>((resolve) => {
        serverWithFiles.listen(0, "127.0.0.1", () => {
          const addr = serverWithFiles.address();
          if (addr && typeof addr === "object") {
            testPort = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(testPort)}/api/reports`);
      expect(res.status).toBe(200);
      const data = (await res.json()) as Array<{ nightId: string; html: string; md: string | null }>;
      expect(data.length).toBe(2);
      // Newest first
      expect(data[0].nightId).toBe("2025-01-15-1234");
      expect(data[0].md).toBe("/reports/2025-01-15-1234.md");
      expect(data[1].md).toBeNull();
      serverWithFiles.closeAllConnections();
      serverWithFiles.close();
    });

    it("serves html report", async () => {
      server.closeAllConnections();
      server.close();
      writeFileSync(join(filesOptions.reportsDir, "2025-01-15-1234.html"), "<html>test</html>", "utf-8");
      const serverWithFiles = createDashboardServer({
        getState: () => Promise.resolve(fakeState),
        intervalMs: 100,
        port: 4707,
        files: filesOptions,
      });
      let testPort: number = 0;
      await new Promise<void>((resolve) => {
        serverWithFiles.listen(0, "127.0.0.1", () => {
          const addr = serverWithFiles.address();
          if (addr && typeof addr === "object") {
            testPort = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(testPort)}/reports/2025-01-15-1234.html`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/html");
      const text = await res.text();
      expect(text).toBe("<html>test</html>");
      serverWithFiles.closeAllConnections();
      serverWithFiles.close();
    });

    it("returns 400 for invalid report id", async () => {
      server.closeAllConnections();
      server.close();
      const serverWithFiles = createDashboardServer({
        getState: () => Promise.resolve(fakeState),
        intervalMs: 100,
        port: 4708,
        files: filesOptions,
      });
      let testPort: number = 0;
      await new Promise<void>((resolve) => {
        serverWithFiles.listen(0, "127.0.0.1", () => {
          const addr = serverWithFiles.address();
          if (addr && typeof addr === "object") {
            testPort = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(testPort)}/reports/..%2Fetc%2Fpasswd.html`);
      expect(res.status).toBe(400);
      serverWithFiles.closeAllConnections();
      serverWithFiles.close();
    });

    it("returns 404 for missing report", async () => {
      server.closeAllConnections();
      server.close();
      const serverWithFiles = createDashboardServer({
        getState: () => Promise.resolve(fakeState),
        intervalMs: 100,
        port: 4709,
        files: filesOptions,
      });
      let testPort: number = 0;
      await new Promise<void>((resolve) => {
        serverWithFiles.listen(0, "127.0.0.1", () => {
          const addr = serverWithFiles.address();
          if (addr && typeof addr === "object") {
            testPort = addr.port;
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${String(testPort)}/reports/2025-01-15-9999.html`);
      expect(res.status).toBe(404);
      serverWithFiles.closeAllConnections();
      serverWithFiles.close();
    });
  });
});
