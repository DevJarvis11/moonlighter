import http from "node:http";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { renderDashboardPage } from "./page.js";
import { ControlError } from "./control.js";

export { ControlError };

export interface DashboardServerOptions {
  getState: () => Promise<unknown>;
  intervalMs: number;
  getHistory?: () => Promise<unknown>;
  control?: {
    status(): Promise<unknown>;
    start(body: unknown): Promise<unknown>;
    stop(): Promise<unknown>;
    pullPlug(): Promise<unknown>;
  };
  port?: number;
  files?: {
    runsDir: string;
    reportsDir: string;
    verifyScript: string;
  };
  target?: {
    owner: string;
    repo: string;
  };
}

async function readJsonBody<T>(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  maxBytes: number,
): Promise<T | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;

    req.on("data", (chunk: Buffer) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > maxBytes) {
        tooLarge = true;
        res.writeHead(413, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Request body too large" }));
        req.removeAllListeners("data");
        req.resume();
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (tooLarge) return;
      const bodyStr = Buffer.concat(chunks).toString("utf-8");
      try {
        resolve(JSON.parse(bodyStr) as T);
      } catch {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Invalid JSON" }));
        resolve(null);
      }
    });
  });
}

export function createDashboardServer(options: DashboardServerOptions): http.Server {
  const { getState, intervalMs, getHistory, control } = options;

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

    if (url.pathname === "/api/history") {
      if (!getHistory) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "not found" }));
        return;
      }
      void getHistory()
        .then((history) => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(history));
        })
        .catch(() => {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "failed" }));
        });
      return;
    }

    if (url.pathname === "/api/control" && control) {
      void control.status()
        .then((status) => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(status));
        })
        .catch(() => {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "control unavailable" }));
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
          const controlStatus = control ? await control.status().catch(() => null) : null;
          res.write(`data: ${JSON.stringify({ live: state, control: controlStatus })}\n\n`);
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

    // POST /api/run/start
    if (req.method === "POST" && url.pathname === "/api/run/start") {
      if (!control) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "not found" }));
        return;
      }
      
      // Check required header
      const missionControlHeader = req.headers["x-mission-control"];
      if (missionControlHeader !== "1") {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Forbidden" }));
        return;
      }
      
      // Check Origin if present
      const origin = req.headers["origin"];
      if (origin !== undefined) {
        const expectedOrigins = [
          `http://127.0.0.1:${String(options.port ?? 4646)}`,
          `http://localhost:${String(options.port ?? 4646)}`,
        ];
        if (!expectedOrigins.includes(origin)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Forbidden" }));
          return;
        }
      }
      
      // Read body with max size
      void readJsonBody<unknown>(req, res, 2048)
        .then((body) => {
          if (body === null) return;
          void control.start(body)
            .then((result) => {
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end(JSON.stringify(result));
            })
            .catch((err: unknown) => {
              if (err instanceof ControlError || (err !== null && typeof err === "object" && (err as Record<string, unknown>).name === "ControlError" && typeof (err as Record<string, unknown>).status === "number")) {
                res.writeHead((err as Record<string, unknown>).status as 400 | 409, { "Content-Type": "application/json" });
                res.end(JSON.stringify({ error: (err as Error).message }));
              } else {
                res.writeHead(500, { "Content-Type": "application/json" });
                res.end(JSON.stringify({ error: "internal error" }));
              }
            });
        });
      return;
    }

    // POST /api/run/stop
    if (req.method === "POST" && url.pathname === "/api/run/stop") {
      if (!control) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "not found" }));
        return;
      }
      
      // Check required header
      const missionControlHeader = req.headers["x-mission-control"];
      if (missionControlHeader !== "1") {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Forbidden" }));
        return;
      }
      
      // Check Origin if present
      const origin = req.headers["origin"];
      if (origin !== undefined) {
        const expectedOrigins = [
          `http://127.0.0.1:${String(options.port ?? 4646)}`,
          `http://localhost:${String(options.port ?? 4646)}`,
        ];
        if (!expectedOrigins.includes(origin)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Forbidden" }));
          return;
        }
      }
      
      void control.stop()
        .then((result) => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(result));
        })
        .catch((err: unknown) => {
          if (err instanceof ControlError || (err !== null && typeof err === "object" && (err as Record<string, unknown>).name === "ControlError" && typeof (err as Record<string, unknown>).status === "number")) {
            res.writeHead((err as Record<string, unknown>).status as 400 | 409, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: (err as Error).message }));
          } else {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "internal error" }));
          }
        });
      return;
    }

    // POST /api/run/kill
    if (req.method === "POST" && url.pathname === "/api/run/kill") {
      if (!control) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "not found" }));
        return;
      }
      
      // Check required header
      const missionControlHeader = req.headers["x-mission-control"];
      if (missionControlHeader !== "1") {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Forbidden" }));
        return;
      }
      
      // Check Origin if present
      const origin = req.headers["origin"];
      if (origin !== undefined) {
        const expectedOrigins = [
          `http://127.0.0.1:${String(options.port ?? 4646)}`,
          `http://localhost:${String(options.port ?? 4646)}`,
        ];
        if (!expectedOrigins.includes(origin)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Forbidden" }));
          return;
        }
      }
      
      void control.pullPlug()
        .then((result) => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(result));
        })
        .catch((err: unknown) => {
          if (err instanceof ControlError || (err !== null && typeof err === "object" && (err as Record<string, unknown>).name === "ControlError" && typeof (err as Record<string, unknown>).status === "number")) {
            res.writeHead((err as Record<string, unknown>).status as 400 | 409, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: (err as Error).message }));
          } else {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "internal error" }));
          }
        });
      return;
    }

    // 405 for non-POST on run endpoints
    if (["/api/run/start", "/api/run/stop", "/api/run/kill"].includes(url.pathname)) {
      res.writeHead(405, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Method not allowed" }));
      return;
    }

    // Constants for validation
    const nightIdPattern = /^\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?$/;

    // GET /api/log?night=<id>&limit=<n>
    if (url.pathname === "/api/log") {
      if (!options.files) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "not found" }));
        return;
      }

      const night = url.searchParams.get("night");
      if (!night || !nightIdPattern.test(night)) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Bad night id" }));
        return;
      }

      const limitParam = url.searchParams.get("limit");
      let limit = 200;
      if (limitParam) {
        const parsed = parseInt(limitParam, 10);
        if (isNaN(parsed) || parsed < 1 || parsed > 500) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Bad night id" }));
          return;
        }
        limit = parsed;
      }

      try {
        const logPath = join(options.files.runsDir, `${night}.jsonl`);
        if (!existsSync(logPath)) {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "No log for this night" }));
          return;
        }

        const content = readFileSync(logPath, "utf-8");
        const rawLines = content.trim().split("\n");
        type LogLine = { time?: unknown; level?: unknown; event?: unknown; msg?: unknown; data?: unknown } | { msg: string; malformed: true };
        const lines: LogLine[] = [];
        for (const rawLine of rawLines) {
          try {
            const parsed: unknown = JSON.parse(rawLine);
            if (typeof parsed === "object" && parsed !== null) {
              const p = parsed as Record<string, unknown>;
              lines.push({
                time: p["time"],
                level: p["level"],
                event: p["event"],
                msg: p["msg"],
                data: p["data"],
              });
            } else {
              const truncated = rawLine.length > 300 ? rawLine.slice(0, 300) : rawLine;
              lines.push({ msg: truncated, malformed: true });
            }
          } catch {
            const truncated = rawLine.length > 300 ? rawLine.slice(0, 300) : rawLine;
            lines.push({ msg: truncated, malformed: true });
          }
        }

        // Return newest first
        lines.reverse();
        const limitedLines = lines.slice(0, limit);

        const stats = statSync(logPath);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
          path: `runs/${night}.jsonl`,
          sizeBytes: stats.size,
          lineCount: rawLines.length,
          lines: limitedLines,
        }));
      } catch {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "internal error" }));
      }
      return;
    }

    // GET /api/proof?night=<id>
    if (url.pathname === "/api/proof") {
      if (!options.files) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "not found" }));
        return;
      }

      const night = url.searchParams.get("night");
      if (!night || !nightIdPattern.test(night)) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Bad night id" }));
        return;
      }

      void (async () => {
        try {
          const files = options.files;
          if (!files) {
            res.writeHead(404, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "not found" }));
            return;
          }
          const logPath = join(files.runsDir, `${night}.jsonl`);
          if (!existsSync(logPath)) {
            res.writeHead(404, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "No log for this night" }));
            return;
          }

          const content = readFileSync(logPath, "utf-8");
          // Dynamically import verify script
          const verifyModule = await import(pathToFileURL(files.verifyScript).href) as {
            parseLines: (c: string) => { lines: unknown[]; nightIds: Set<string>; heartbeats: unknown[]; events: Record<string, number> };
            computeSpansAndGaps: (l: unknown[]) => { first?: string; last?: string; span?: { hours: number; minutes: number; ms: number }; largestGap?: { gapMs: number; gapMin: number } };
            evaluateChecks: (p: unknown) => unknown[];
          };
          const parseResult = verifyModule.parseLines(content);
          const parsedLines = parseResult.lines;
          const nightIds = parseResult.nightIds;
          const events = parseResult.events;
          const spansResult = verifyModule.computeSpansAndGaps(parsedLines);
          const first = spansResult.first;
          const last = spansResult.last;
          const span = spansResult.span;
          const largestGap = spansResult.largestGap;
          const checks = verifyModule.evaluateChecks({ span, largestGap, events, nightIds });

          const owner = options.target?.owner ?? "unknown";
          const repo = options.target?.repo ?? "unknown";
          const command = `pnpm verify:run runs/${night}.jsonl --repo ${owner}/${repo}`;

          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({
            path: `runs/${night}.jsonl`,
            first,
            last,
            span,
            largestGap,
            nightIds: [...nightIds],
            events,
            checks,
            command,
          }));
        } catch {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "internal error" }));
        }
      })();
      return;
    }

    // GET /api/reports
    if (url.pathname === "/api/reports") {
      if (!options.files) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "not found" }));
        return;
      }

      try {
        const entries = readdirSync(options.files.reportsDir, { withFileTypes: true });
        const reports: Array<{ nightId: string; html: string; md: string | null }> = [];
        for (const entry of entries) {
          if (!entry.isFile()) continue;
          const name = entry.name;
          if (!nightIdPattern.test(name.replace(/\.html$/, "").replace(/\.md$/, ""))) continue;
          
          if (name.endsWith(".html")) {
            const nightId = name.replace(/\.html$/, "");
            const mdPath = join(options.files.reportsDir, `${nightId}.md`);
            reports.push({
              nightId,
              html: `/reports/${nightId}.html`,
              md: existsSync(mdPath) ? `/reports/${nightId}.md` : null,
            });
          }
        }
        // Sort newest first
        reports.sort((a, b) => b.nightId.localeCompare(a.nightId));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(reports));
      } catch {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "internal error" }));
      }
      return;
    }

    // GET /reports/<id>.html and /reports/<id>.md
    if (url.pathname.startsWith("/reports/")) {
      if (!options.files) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "not found" }));
        return;
      }

      const filename = url.pathname.slice("/reports/".length);
      const nightId = filename.replace(/\.(html|md)$/, "");
      if (!nightIdPattern.test(nightId)) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Bad night id" }));
        return;
      }

      const filePath = join(options.files.reportsDir, filename);
      if (!existsSync(filePath)) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "not found" }));
        return;
      }

      try {
        const content = readFileSync(filePath, "utf-8");
        const contentType = filename.endsWith(".html") ? "text/html" : "text/markdown";
        res.writeHead(200, { "Content-Type": `${contentType}; charset=utf-8` });
        res.end(content);
      } catch {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "internal error" }));
      }
      return;
    }

    // 404 for unknown paths
    res.writeHead(404);
    res.end();
  });

  return server;
}
