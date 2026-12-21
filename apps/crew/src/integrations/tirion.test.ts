import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { join } from "node:path";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildFixPrompt, runTirion, relatedTestPath } from "./tirion.js";
import type { SonarIssue } from "@moonlighter/shared";

const TEST_TMP = join(import.meta.dirname, "../.test-tmp");
const FAKE_TIRION_PATH = fileURLToPath(new URL("../../../../scripts/fake-tirion", import.meta.url));

// Helper to create a temp worktree
async function createTempWorktree(name: string): Promise<string> {
  const worktree = join(TEST_TMP, name);
  await mkdir(worktree, { recursive: true });
  return worktree;
}

// Helper to write a prompt file
async function writePromptFile(worktree: string, content: string): Promise<string> {
  const promptPath = join(worktree, "prompt.txt");
  await writeFile(promptPath, content, "utf-8");
  return promptPath;
}

describe("buildFixPrompt", () => {
  it("includes playbook and constraints", () => {
    const issue: SonarIssue = {
      key: "AY7h8Xyz",
      rule: "python:S4790",
      component: "streamlink:src/streamlink/utils/crypto.py",
      file: "src/streamlink/utils/crypto.py",
      line: 42,
      message: "Make sure that this MD5 hash algorithm is not used for security purposes.",
      effortMin: 5,
      severity: "CRITICAL",
    };

    const prompt = buildFixPrompt(issue, {
      playbook: "Keep the same algorithm. Add `usedforsecurity=False` to the hashlib call.",
      testCommand: ["uv", "run", "--frozen", "pytest", "-q"],
      maxFiles: 3,
    });

    // Must include issue details
    expect(prompt).toContain("python:S4790");
    expect(prompt).toContain("src/streamlink/utils/crypto.py");
    expect(prompt).toContain("42");
    expect(prompt).toContain("Make sure that this MD5 hash algorithm is not used for security purposes.");

    // Must include playbook when provided
    expect(prompt).toContain("Keep the same algorithm. Add `usedforsecurity=False` to the hashlib call.");

    // Must include constraints
    expect(prompt).toContain("Make the smallest change that resolves this specific issue without changing behavior.");
    expect(prompt).toContain("Do not add suppression comments (NOSONAR, noqa, type: ignore).");
    // Should now instruct to run related tests with test file hint
    expect(prompt).toContain("run only the related tests: uv run --frozen pytest -q");
    expect(prompt).toContain("tests/streamlink/utils/test_crypto.py");
    expect(prompt).toContain("The environment is already installed; do not install anything.");
    expect(prompt).toContain("If this issue cannot be fixed without changing behavior, make no change and explain why in one sentence.");
  });

  it("includes feedback when provided", () => {
    const issue: SonarIssue = {
      key: "AY7h8Xyz",
      rule: "python:S4790",
      component: "streamlink:src/streamlink/utils/crypto.py",
      file: "src/streamlink/utils/crypto.py",
      line: 42,
      message: "Make sure that this MD5 hash algorithm is not used for security purposes.",
      effortMin: 5,
      severity: "CRITICAL",
    };

    const prompt = buildFixPrompt(issue, {
      feedback: "Previous fix failed SonarQube quality gate: coverage dropped below threshold.",
      testCommand: ["pytest"],
      maxFiles: 3,
    });

    expect(prompt).toContain("Previous fix failed SonarQube quality gate: coverage dropped below threshold.");
  });

  it("includes the File: line for fake-tirion to parse", () => {
    const issue: SonarIssue = {
      key: "AY7h8Xyz",
      rule: "python:S4790",
      component: "streamlink:src/streamlink/utils/crypto.py",
      file: "src/streamlink/utils/crypto.py",
      line: 42,
      message: "Issue message",
      effortMin: 5,
      severity: "CRITICAL",
    };

    const prompt = buildFixPrompt(issue, {
      testCommand: ["pytest"],
      maxFiles: 3,
    });

    expect(prompt).toContain("File: src/streamlink/utils/crypto.py");
    // Should include test file hint
    expect(prompt).toContain("tests/streamlink/utils/test_crypto.py");
  });

  it("works without playbook", () => {
    const issue: SonarIssue = {
      key: "AY7h8Xyz",
      rule: "python:S1763",
      component: "streamlink:src/streamlink/plugin/plugin.py",
      file: "src/streamlink/plugin/plugin.py",
      line: 100,
      message: "Remove or refactor this unreachable code.",
      effortMin: 10,
      severity: "MAJOR",
    };

    const prompt = buildFixPrompt(issue, {
      testCommand: ["pytest"],
      maxFiles: 3,
    });

    expect(prompt).toContain("python:S1763");
    expect(prompt).toContain("Remove or refactor this unreachable code.");
  });
});

describe("relatedTestPath", () => {
  it("maps src/streamlink/plugins/<name>.py to tests/plugins/test_<name>.py", () => {
    expect(relatedTestPath("src/streamlink/plugins/twitch.py")).toBe("tests/plugins/test_twitch.py");
    expect(relatedTestPath("src/streamlink/plugins/youtube.py")).toBe("tests/plugins/test_youtube.py");
  });

  it("maps src/<path>.py to tests/<path-prefix>/test_<name>.py", () => {
    expect(relatedTestPath("src/streamlink/utils/crypto.py")).toBe("tests/streamlink/utils/test_crypto.py");
    expect(relatedTestPath("src/streamlink/session.py")).toBe("tests/streamlink/test_session.py");
  });

  it("returns tests/ files unchanged", () => {
    expect(relatedTestPath("tests/plugins/test_twitch.py")).toBe("tests/plugins/test_twitch.py");
    expect(relatedTestPath("tests/streamlink/utils/test_crypto.py")).toBe("tests/streamlink/utils/test_crypto.py");
  });

  it("returns null for non-matching patterns", () => {
    expect(relatedTestPath("docs/readme.md")).toBe(null);
    expect(relatedTestPath("setup.py")).toBe(null);
  });
});

describe("runTirion", () => {
  beforeEach(async () => {
    // Ensure test tmp directory exists and is clean
    if (existsSync(TEST_TMP)) {
      await rm(TEST_TMP, { recursive: true });
    }
    await mkdir(TEST_TMP, { recursive: true });
  });

  afterEach(async () => {
    // Clean up
    if (existsSync(TEST_TMP)) {
      await rm(TEST_TMP, { recursive: true });
    }
  });

  it("classifies exit codes: edit mode -> done", async () => {
    const worktree = await createTempWorktree("test-edit");
    // Create a file to be edited
    await writeFile(join(worktree, "test.py"), "# original\n", "utf-8");

    const prompt = buildFixPrompt(
      {
        key: "test-1",
        rule: "python:S1234",
        component: "test:test.py",
        file: "test.py",
        line: 1,
        message: "Test issue",
        effortMin: 5,
        severity: "MAJOR",
      },
      { testCommand: ["pytest"], maxFiles: 3 }
    );
    const promptFile = await writePromptFile(worktree, prompt);

    const result = await runTirion({
      bin: FAKE_TIRION_PATH,
      promptFile,
      cwd: worktree,
      timeoutSec: 10,
    });

    expect(result.status).toBe("done");
    expect(result.exitCode).toBe(0);
    expect(result.finalText).toContain("fixed");
    // Should have parsed tokens/cost
    expect(result.inputTokens).toBeGreaterThanOrEqual(0);
    expect(result.outputTokens).toBeGreaterThanOrEqual(0);
  });

  it("classifies exit codes: noop mode -> done", async () => {
    const worktree = await createTempWorktree("test-noop");
    const prompt = "Test prompt without File line";
    const promptFile = await writePromptFile(worktree, prompt);

    const result = await runTirion({
      bin: FAKE_TIRION_PATH,
      promptFile,
      cwd: worktree,
      timeoutSec: 10,
      extraEnv: { FAKE_TIRION_MODE: "noop" },
    });

    expect(result.status).toBe("done");
    expect(result.exitCode).toBe(0);
  });

  it("classifies exit codes: garbage mode -> failed (unparseable result)", async () => {
    const worktree = await createTempWorktree("test-garbage");
    const prompt = "Test prompt";
    const promptFile = await writePromptFile(worktree, prompt);

    const result = await runTirion({
      bin: FAKE_TIRION_PATH,
      promptFile,
      cwd: worktree,
      timeoutSec: 10,
      extraEnv: { FAKE_TIRION_MODE: "garbage" },
    });

    expect(result.status).toBe("failed");
    expect(result.exitCode).toBe(0);
    expect(result.finalText).toBe("unparseable result");
  });

  it("classifies exit codes: exit75 -> retryable", async () => {
    const worktree = await createTempWorktree("test-exit75");
    const prompt = "Test prompt";
    const promptFile = await writePromptFile(worktree, prompt);

    const result = await runTirion({
      bin: FAKE_TIRION_PATH,
      promptFile,
      cwd: worktree,
      timeoutSec: 10,
      extraEnv: { FAKE_TIRION_MODE: "exit75" },
    });

    expect(result.status).toBe("retryable");
    expect(result.exitCode).toBe(75);
  });

  it("classifies exit codes: exit1 -> failed", async () => {
    const worktree = await createTempWorktree("test-exit1");
    const prompt = "Test prompt";
    const promptFile = await writePromptFile(worktree, prompt);

    const result = await runTirion({
      bin: FAKE_TIRION_PATH,
      promptFile,
      cwd: worktree,
      timeoutSec: 10,
      extraEnv: { FAKE_TIRION_MODE: "exit1" },
    });

    expect(result.status).toBe("failed");
    expect(result.exitCode).toBe(1);
  });

  it("classifies exit codes: exit2 -> bad_command", async () => {
    const worktree = await createTempWorktree("test-exit2");
    const prompt = "Test prompt";
    const promptFile = await writePromptFile(worktree, prompt);

    const result = await runTirion({
      bin: FAKE_TIRION_PATH,
      promptFile,
      cwd: worktree,
      timeoutSec: 10,
      extraEnv: { FAKE_TIRION_MODE: "exit2" },
    });

    expect(result.status).toBe("bad_command");
    expect(result.exitCode).toBe(2);
  });

  it("classifies exit codes: exit3 -> bad_command", async () => {
    const worktree = await createTempWorktree("test-exit3");
    const prompt = "Test prompt";
    const promptFile = await writePromptFile(worktree, prompt);

    const result = await runTirion({
      bin: FAKE_TIRION_PATH,
      promptFile,
      cwd: worktree,
      timeoutSec: 10,
      extraEnv: { FAKE_TIRION_MODE: "exit3" },
    });

    expect(result.status).toBe("bad_command");
    expect(result.exitCode).toBe(3);
  });

  it("honours timeout: hang -> cancelled", async () => {
    const worktree = await createTempWorktree("test-hang");
    const prompt = "Test prompt";
    const promptFile = await writePromptFile(worktree, prompt);

    const startTime = Date.now();
    const result = await runTirion({
      bin: FAKE_TIRION_PATH,
      promptFile,
      cwd: worktree,
      timeoutSec: 1,
      graceMs: 200,
      extraEnv: { FAKE_TIRION_MODE: "hang" },
    });
    const elapsed = Date.now() - startTime;

    expect(result.status).toBe("cancelled");
    // Should timeout after timeoutSec + graceMs = 1000 + 200 = 1200ms
    // With SIGTERM then SIGKILL after 5s. Our grace is 200ms so total ~1.2s
    expect(elapsed).toBeLessThan(7000); // generous upper bound
    expect(elapsed).toBeGreaterThanOrEqual(1000);
  });

  it("never throws: bad_command on ENOENT", async () => {
    const worktree = await createTempWorktree("test-enoent");
    const prompt = "Test prompt";
    const promptFile = await writePromptFile(worktree, prompt);

    const result = await runTirion({
      bin: "/nonexistent/bin/tirion",
      promptFile,
      cwd: worktree,
      timeoutSec: 10,
    });

    expect(result.status).toBe("bad_command");
  });

  it("strips GH_TOKEN, SONAR_TOKEN, DATABASE_URL from child env", async () => {
    const worktree = await createTempWorktree("test-env");
    const prompt = "Test prompt";
    const promptFile = await writePromptFile(worktree, prompt);

    const result = await runTirion({
      bin: FAKE_TIRION_PATH,
      promptFile,
      cwd: worktree,
      timeoutSec: 10,
      extraEnv: {
        FAKE_TIRION_MODE: "env",
        GH_TOKEN: "secret-gh-token",
        SONAR_TOKEN: "secret-sonar-token",
        DATABASE_URL: "secret-db-url",
        AWS_BEARER_TOKEN_BEDROCK: "secret-bedrock", // should be kept
      },
    });

    expect(result.status).toBe("done");
    // The fake-tirion in 'env' mode prints which env vars are present
    expect(result.finalText).toContain("GH_TOKEN=absent");
    expect(result.finalText).toContain("SONAR_TOKEN=absent");
    expect(result.finalText).toContain("DATABASE_URL=absent");
    expect(result.finalText).toContain("AWS_BEARER_TOKEN_BEDROCK=present");
  });

  it("extracts tokens and cost from result-json usage.session", async () => {
    const worktree = await createTempWorktree("test-tokens");
    await writeFile(join(worktree, "test.py"), "# original\n", "utf-8");

    const prompt = buildFixPrompt(
      {
        key: "test-1",
        rule: "python:S1234",
        component: "test:test.py",
        file: "test.py",
        line: 1,
        message: "Test issue",
        effortMin: 5,
        severity: "MAJOR",
      },
      { testCommand: ["pytest"], maxFiles: 3 }
    );
    const promptFile = await writePromptFile(worktree, prompt);

    const result = await runTirion({
      bin: FAKE_TIRION_PATH,
      promptFile,
      cwd: worktree,
      timeoutSec: 10,
      extraEnv: { FAKE_TIRION_MODE: "noop-with-usage" },
    });

    // Check that it parsed tokens/cost from result-json
    expect(result.inputTokens).toBeGreaterThanOrEqual(0);
    expect(result.outputTokens).toBeGreaterThanOrEqual(0);
    expect(result.costUsd).toBeGreaterThanOrEqual(0);
  });

  it("extracts tokens and cost from stderr summary as fallback", async () => {
    const worktree = await createTempWorktree("test-stderr-tokens");
    await writeFile(join(worktree, "test.py"), "# original\n", "utf-8");

    const prompt = buildFixPrompt(
      {
        key: "test-1",
        rule: "python:S1234",
        component: "test:test.py",
        file: "test.py",
        line: 1,
        message: "Test issue",
        effortMin: 5,
        severity: "MAJOR",
      },
      { testCommand: ["pytest"], maxFiles: 3 }
    );
    const promptFile = await writePromptFile(worktree, prompt);

    const result = await runTirion({
      bin: FAKE_TIRION_PATH,
      promptFile,
      cwd: worktree,
      timeoutSec: 10,
      extraEnv: { FAKE_TIRION_MODE: "edit-stderr-tokens" },
    });

    // Should still get tokens from stderr summary line
    expect(result.inputTokens).toBeGreaterThanOrEqual(0);
    expect(result.outputTokens).toBeGreaterThanOrEqual(0);
    expect(result.costUsd).toBeGreaterThanOrEqual(0);
  });
});
