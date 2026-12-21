import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createLogger } from "./logger.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

describe("createLogger", () => {
  let tmpDir: string;
  const nightId = "2026-12-18-1200";

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "logger-test-"));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("creates a logger that writes to stdout and file", () => {
    const logger = createLogger({ nightId, runsDir: tmpDir });
    const logFile = path.join(tmpDir, `${nightId}.jsonl`);

    logger.info({ msg: "test message" });

    expect(fs.existsSync(logFile)).toBe(true);
    const contents = fs.readFileSync(logFile, "utf-8");
    const lines = contents.trim().split("\n");
    expect(lines.length).toBeGreaterThan(0);

    const parsed = JSON.parse(lines[0]) as Record<string, unknown>;

    expect(parsed.msg).toBe("test message");
  });

  it("redacts secrets", () => {
    const logger = createLogger({ nightId, runsDir: tmpDir });
    const logFile = path.join(tmpDir, `${nightId}.jsonl`);

    // Test various secret redaction patterns
    logger.info({
      secrets: {
        ghToken: "ghp_secret123",
        bedrockKey: "bedrock_secret123",
        sonarToken: "sonar_secret123",
        databaseUrl: "postgres://secret",
      },
    });

    logger.info({ token: "my-secret-token" });
    logger.info({ apiKey: "my-api-key" });
    logger.info({ authorization: "Bearer token123" });

    const contents = fs.readFileSync(logFile, "utf-8");
    const lines = contents.trim().split("\n");

    for (const line of lines) {
      const parsed = JSON.parse(line) as Record<string, unknown>;

      // Check that secrets are redacted
      if (parsed.secrets) {
        const secrets = parsed.secrets as Record<string, string>;
        expect(secrets.ghToken).toBe("[Redacted]");
        expect(secrets.bedrockKey).toBe("[Redacted]");
        expect(secrets.sonarToken).toBe("[Redacted]");
        expect(secrets.databaseUrl).toBe("[Redacted]");
      }

      if (parsed.token !== undefined) {
        expect(parsed.token).toBe("[Redacted]");
      }

      if (parsed.apiKey !== undefined) {
        expect(parsed.apiKey).toBe("[Redacted]");
      }

      if (parsed.authorization !== undefined) {
        expect(parsed.authorization).toBe("[Redacted]");
      }
    }

    // Make sure the actual secret values don't appear in the log
    expect(contents).not.toContain("ghp_secret123");
    expect(contents).not.toContain("bedrock_secret123");
    expect(contents).not.toContain("sonar_secret123");
    expect(contents).not.toContain("postgres://secret");
    expect(contents).not.toContain("my-secret-token");
    expect(contents).not.toContain("my-api-key");
    expect(contents).not.toContain("Bearer token123");
  });

  it("redacts nested token fields", () => {
    const logger = createLogger({ nightId, runsDir: tmpDir });
    const logFile = path.join(tmpDir, `${nightId}.jsonl`);

    logger.info({
      response: {
        headers: {
          authorization: "Bearer xyz",
        },
        body: {
          token: "abc123",
        },
      },
    });

    const contents = fs.readFileSync(logFile, "utf-8");
    expect(contents).not.toContain("Bearer xyz");
    expect(contents).not.toContain("abc123");
    expect(contents).toContain("[Redacted]");
  });

  it("includes ISO timestamp, nightId base, and omits pid/hostname", () => {
    const logger = createLogger({ nightId, runsDir: tmpDir });
    const logFile = path.join(tmpDir, `${nightId}.jsonl`);

    logger.info({ token: "secret-value" });

    const contents = fs.readFileSync(logFile, "utf-8");
    const lines = contents.trim().split("\n");
    expect(lines.length).toBeGreaterThan(0);

    const parsed = JSON.parse(lines[0]) as Record<string, unknown>;

    // time should be an ISO-8601 string
    expect(typeof parsed.time).toBe("string");
    expect(parsed.time).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

    // nightId should be present in base
    expect(parsed.nightId).toBe(nightId);

    // pid and hostname should be absent
    expect(parsed).not.toHaveProperty("pid");
    expect(parsed).not.toHaveProperty("hostname");

    // token should be redacted
    expect(parsed.token).toBe("[Redacted]");
  });
});
