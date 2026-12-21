import http from "node:http";
import { renderDashboardPage } from "./page.js";

export interface DashboardServerOptions {
  getState: () => Promise<unknown>;
  intervalMs: number;
}

export function createDashboardServer(options: DashboardServerOptions): http.Server {
  const { getState, intervalMs } = options;

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

    if (url.pathname === "/") {
      const html = renderDashboardPage();
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(html);
      return;
    }

    if (url.pathname === "/api/state") {
      void getState()
        .then((state) => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(state));
        })
        .catch(() => {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "state unavailable" }));
        });
      return;
    }

    if (url.pathname === "/api/stream") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });

      // Track if response is still open and if a tick is in progress
      let isResponseOpen = true;
      let tickInProgress = false;

      // Send state with error handling
      const sendState = async () => {
        if (!isResponseOpen) return;
        try {
          const state = await getState();
          res.write(`data: ${JSON.stringify(state)}\n\n`);
        } catch {
          // Skip this tick on error, don't crash
        }
      };

      // Send initial state immediately
      void sendState();

      // Send state updates periodically
      const timer = setInterval(() => {
        // Skip if a previous tick is still running
        if (tickInProgress) return;
        tickInProgress = true;
        void sendState().finally(() => {
          tickInProgress = false;
        });
      }, intervalMs);

      // Clean up on client disconnect
      req.on("close", () => {
        isResponseOpen = false;
        clearInterval(timer);
      });

      return;
    }

    // 404 for unknown paths
    res.writeHead(404);
    res.end();
  });

  return server;
}
