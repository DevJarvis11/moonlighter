import pino from "pino";
import * as path from "node:path";

export function createLogger(opts: {
  nightId: string;
  runsDir: string;
}): pino.Logger {
  const { nightId, runsDir } = opts;

  const logPath = path.join(runsDir, `${nightId}.jsonl`);

  // Redact patterns for secrets
  // These patterns cover all secret paths plus wildcard patterns
  const redact = [
    "secrets.*",
    "*.token",
    "*.*.token",
    "*.apiKey",
    "*.*.apiKey",
    "authorization",
    "*.authorization",
    "*.*.authorization",
    "*.bedrockKey",
    "*.sonarToken",
    "*.ghToken",
    "*.databaseUrl",
    "token",
    "apiKey",
    "bedrockKey",
    "sonarToken",
    "ghToken",
    "databaseUrl",
  ];

  // Create multistream: stdout + file
  const stream = pino.multistream([
    {
      level: "info" as const,
      stream: process.stdout,
    },
    {
      level: "info" as const,
      stream: pino.destination({ dest: logPath, sync: true, mkdir: true }),
    },
  ]);

  const logger = pino(
    {
      level: "info",
      timestamp: pino.stdTimeFunctions.isoTime,
      base: { nightId },
      redact: {
        paths: redact,
        censor: "[Redacted]",
      },
    },
    stream
  );

  return logger;
}
