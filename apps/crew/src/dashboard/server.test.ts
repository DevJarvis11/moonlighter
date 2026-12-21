import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createDashboardServer } from "./server.js";

describe("createDashboardServer", () => {
  let server: ReturnType<typeof createDashboardServer>;
  let port: number;

  beforeEach(async () => {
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
    const getState = () => Promise.resolve(fakeState);

    server = createDashboardServer({ getState, intervalMs: 100 });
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
});
