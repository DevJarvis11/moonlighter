import { describe, it, expect } from "vitest";
import { createNightBudget } from "./budget.js";
import type { Config } from "@moonlighter/shared";
import { scriptedModel } from "@future-agi/omega-core/testing";


function createTestConfig(): Config {
  return {
    target: {
      repoPath: "/test",
      owner: "test",
      repo: "test",
      baseBranch: "main",
      sonarProjectKey: "test",
      sonarOrganization: "test",
      worktreeRoot: "/test",
      testCommand: ["test"],
    },
    rules: {
      allow: [],
      approvalOnly: [],
      playbooks: {},
    },
    limits: {
      maxFilesPerPr: 1,
      maxLinesPerPr: 10,
      maxAttempts: 3,
      maxEffortMinutes: 5,
      forbiddenPaths: [],
    },
    model: {
      id: "test-model",
      name: "Test Model",
      baseUrl: "https://test.com",
      inputPerMillionUsd: 1.2,
      outputPerMillionUsd: 3.84,
    },
    tirion: {
      bin: "tirion",
      timeoutSec: 900,
    },
    polling: {
      intervalMs: 1000,
      gateTimeoutMs: 1000,
    },
    secrets: {
      bedrockKey: "test",
      sonarToken: "test",
      ghToken: "test",
      databaseUrl: "test",
    },
  };
}

function createFakeModelProvider() {
  return scriptedModel({ id: "test-model", turns: ["test"] });
}

describe("createNightBudget", () => {
  it("builds price table from config", () => {
    const cfg = createTestConfig();
    const baseModel = createFakeModelProvider();

    const budget = createNightBudget({
      nightId: "test-night",
      budgetUsd: 10,
      cfg,
      spentUsd: 0,
      baseModel,
    });

    // Ledger should have the correct price table
    expect(budget.ledger.snapshot()).toBeDefined();
  });

  it("carries initialSpend correctly", () => {
    const cfg = createTestConfig();
    const baseModel = createFakeModelProvider();

    const budget = createNightBudget({
      nightId: "test-night",
      budgetUsd: 10,
      cfg,
      spentUsd: 2.5,
      baseModel,
    });

    expect(budget.spentUsd()).toBe(2.5);
  });

  it("isExhausted returns true when budgetUsd <= spentUsd", () => {
    const cfg = createTestConfig();
    const baseModel = createFakeModelProvider();

    const budget = createNightBudget({
      nightId: "test-night",
      budgetUsd: 5,
      cfg,
      spentUsd: 5,
      baseModel,
    });

    expect(budget.isExhausted()).toBe(true);
  });

  it("isExhausted returns false when budgetUsd > spentUsd", () => {
    const cfg = createTestConfig();
    const baseModel = createFakeModelProvider();

    const budget = createNightBudget({
      nightId: "test-night",
      budgetUsd: 10,
      cfg,
      spentUsd: 5,
      baseModel,
    });

    expect(budget.isExhausted()).toBe(false);
  });
});
