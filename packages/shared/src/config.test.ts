import { describe, it, expect } from "vitest";
import { loadConfig } from "./config.js";
import * as fs from "node:fs";

describe("loadConfig", () => {
  const fullEnv = {
    AWS_BEARER_TOKEN_BEDROCK: "bedrock-key",
    SONAR_TOKEN: "sonar-key",
    GH_TOKEN: "ghp_testkey",
    DATABASE_URL: "postgresql://localhost:5432/test",
  };

  it("parses the repo config with setup command", () => {
    const yamlPath = new URL(
      "../../../moonlighter.config.yaml",
      import.meta.url
    );
    const yamlText = fs.readFileSync(yamlPath, "utf-8");
    const config = loadConfig(fullEnv, yamlText);
    expect(config.limits.maxAttempts).toBe(3);
    expect(config.rules.allow).toContain("python:S4790");
    // setupCommand is optional but present in the config
    expect(config.target.setupCommand).toEqual(["uv", "sync", "--frozen", "--group", "test"]);
  });

  it("rejects missing GH_TOKEN", () => {
    const envWithoutGhToken = { ...fullEnv };
    delete (envWithoutGhToken as Partial<typeof fullEnv>).GH_TOKEN;

    expect(() => {
      loadConfig(envWithoutGhToken, "");
    }).toThrow(/GH_TOKEN/);
  });

  it("rejects missing SONAR_TOKEN", () => {
    const envWithoutSonarToken = { ...fullEnv };
    delete (envWithoutSonarToken as Partial<typeof fullEnv>).SONAR_TOKEN;

    expect(() => {
      loadConfig(envWithoutSonarToken, "");
    }).toThrow(/SONAR_TOKEN/);
  });

  it("rejects missing DATABASE_URL", () => {
    const envWithoutDatabaseUrl = { ...fullEnv };
    delete (envWithoutDatabaseUrl as Partial<typeof fullEnv>).DATABASE_URL;

    expect(() => {
      loadConfig(envWithoutDatabaseUrl, "");
    }).toThrow(/DATABASE_URL/);
  });

  it("rejects missing AWS_BEARER_TOKEN_BEDROCK", () => {
    const envWithoutBedrockKey = { ...fullEnv };
    delete (envWithoutBedrockKey as Partial<typeof fullEnv>)
      .AWS_BEARER_TOKEN_BEDROCK;

    expect(() => {
      loadConfig(envWithoutBedrockKey, "");
    }).toThrow(/AWS_BEARER_TOKEN_BEDROCK/);
  });
  
  it("rules.approvalOnly defaults to empty array", () => {
    const yamlWithApprovalOnly = `
target:
  repoPath: "/test"
  owner: "test"
  repo: "test"
  baseBranch: "main"
  sonarProjectKey: "test"
  sonarOrganization: "test"
  worktreeRoot: "/tmp/wt"
  testCommand:
    - "pytest"
rules:
  allow:
    - "python:S4790"
  playbooks: {}
limits:
  maxFilesPerPr: 3
  maxLinesPerPr: 40
  maxAttempts: 3
  maxEffortMinutes: 30
  forbiddenPaths: []
model:
  id: "test"
  name: "Test"
  baseUrl: "https://example.com"
  inputPerMillionUsd: 1.0
  outputPerMillionUsd: 1.0
tirion:
  bin: "tirion"
  timeoutSec: 60
polling:
  intervalMs: 1000
  gateTimeoutMs: 1000
`;
    const config = loadConfig(fullEnv, yamlWithApprovalOnly);
    expect(config.rules.approvalOnly).toEqual([]);
  });

  it("parses approvalOnly list from config", () => {
    const yamlWithApprovalOnly = `
target:
  repoPath: "/test"
  owner: "test"
  repo: "test"
  baseBranch: "main"
  sonarProjectKey: "test"
  sonarOrganization: "test"
  worktreeRoot: "/tmp/wt"
  testCommand:
    - "pytest"
rules:
  allow:
    - "python:S4790"
  approvalOnly:
    - "python:S1763"
    - "python:S5863"
  playbooks: {}
limits:
  maxFilesPerPr: 3
  maxLinesPerPr: 40
  maxAttempts: 3
  maxEffortMinutes: 30
  forbiddenPaths: []
model:
  id: "test"
  name: "Test"
  baseUrl: "https://example.com"
  inputPerMillionUsd: 1.0
  outputPerMillionUsd: 1.0
tirion:
  bin: "tirion"
  timeoutSec: 60
polling:
  intervalMs: 1000
  gateTimeoutMs: 1000
`;
    const config = loadConfig(fullEnv, yamlWithApprovalOnly);
    expect(config.rules.approvalOnly).toEqual(["python:S1763", "python:S5863"]);
  });

  it("accepts config without setupCommand", () => {
    const yamlWithoutSetup = `
target:
  repoPath: "/test"
  owner: "test"
  repo: "test"
  baseBranch: "main"
  sonarProjectKey: "test"
  sonarOrganization: "test"
  worktreeRoot: "/tmp/wt"
  testCommand:
    - "pytest"
rules:
  allow:
    - "python:S4790"
  playbooks: {}
limits:
  maxFilesPerPr: 3
  maxLinesPerPr: 40
  maxAttempts: 3
  maxEffortMinutes: 30
  forbiddenPaths: []
model:
  id: "test"
  name: "Test"
  baseUrl: "https://example.com"
  inputPerMillionUsd: 1.0
  outputPerMillionUsd: 1.0
tirion:
  bin: "tirion"
  timeoutSec: 60
polling:
  intervalMs: 1000
  gateTimeoutMs: 1000
`;
    const config = loadConfig(fullEnv, yamlWithoutSetup);
    expect(config.target.setupCommand).toBeUndefined();
  });
});
