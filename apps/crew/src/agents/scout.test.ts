import { describe, it, expect, vi } from "vitest";
import { selectCandidates, scout } from "./scout.js";
import type { SonarIssue } from "@moonlighter/shared";
import type { SonarClient } from "../integrations/sonar.js";
import type { GitHubClient } from "../integrations/github.js";
import type { Config } from "@moonlighter/shared";
import type { Logger } from "pino";
import type { Db } from "@moonlighter/db";
import * as dbQueries from "@moonlighter/db";

function makeIssue(overrides: Partial<SonarIssue>): SonarIssue {
  return {
    key: "ISSUE-1",
    rule: "python:S4790",
    component: "foo",
    file: "src/main.py",
    line: 42,
    message: "Use secure hash",
    effortMin: 5,
    severity: "MAJOR",
    ...overrides,
  };
}

function makeConfig(): Config {
  return {
    target: {
      repoPath: "/tmp/repo",
      owner: "DevJarvis11",
      repo: "streamlink",
      baseBranch: "master",
      sonarProjectKey: "DevJarvis11_streamlink",
      sonarOrganization: "devjarvis11",
      worktreeRoot: "/tmp/worktrees",
      testCommand: ["uv", "run", "--frozen", "pytest", "-q"],
    },
    rules: {
      allow: ["python:S4790", "python:S1763", "python:S5863"],
      approvalOnly: [],
      playbooks: {},
    },
    limits: {
      maxFilesPerPr: 3,
      maxLinesPerPr: 40,
      maxAttempts: 3,
      maxEffortMinutes: 30,
      forbiddenPaths: [],
    },
    model: {
      id: "glm5",
      name: "zai.glm-5",
      baseUrl: "https://example.com",
      inputPerMillionUsd: 1.2,
      outputPerMillionUsd: 3.84,
    },
    tirion: {
      bin: "tirion",
      timeoutSec: 900,
    },
    polling: {
      intervalMs: 45000,
      gateTimeoutMs: 1200000,
    },
    secrets: {
      bedrockKey: "test",
      sonarToken: "test-token",
      ghToken: "test-gh-token",
      databaseUrl: "postgres://test",
    },
  };
}

describe("selectCandidates", () => {
  it("filters by allowlist and forbidden paths", () => {
    const issues: SonarIssue[] = [
      makeIssue({ key: "ISSUE-1", rule: "python:S4790", file: "src/main.py", severity: "MAJOR", effortMin: 5 }),
      makeIssue({ key: "ISSUE-2", rule: "python:S1763", file: "src/util.py", severity: "MAJOR", effortMin: 5 }),
      makeIssue({ key: "ISSUE-3", rule: "python:S9999", file: "src/other.py", severity: "MAJOR", effortMin: 5 }), // Not allowed
      makeIssue({ key: "ISSUE-4", rule: "python:S5863", file: ".github/workflows/test.yml", severity: "MAJOR", effortMin: 5 }), // Forbidden path
    ];

    const selected = selectCandidates(issues, {
      allow: ["python:S4790", "python:S1763", "python:S5863"],
      approvalOnly: [],
      forbidden: [".github/**"],
      maxEffortMinutes: 30,
      openPrFiles: new Set(),
      known: new Set(),
    });

    expect(selected).toHaveLength(2);
    expect(selected.map((i) => i.key)).toEqual(["ISSUE-1", "ISSUE-2"]);
  });

  it("skips files with an open PR", () => {
    const issues: SonarIssue[] = [
      makeIssue({ key: "ISSUE-1", rule: "python:S4790", file: "src/main.py", severity: "MAJOR", effortMin: 5 }),
      makeIssue({ key: "ISSUE-2", rule: "python:S1763", file: "src/util.py", severity: "MAJOR", effortMin: 5 }),
    ];

    const selected = selectCandidates(issues, {
      allow: ["python:S4790", "python:S1763"],
      approvalOnly: [],
      forbidden: [],
      maxEffortMinutes: 30,
      openPrFiles: new Set(["src/main.py"]), // has open PR
      known: new Set(),
    });

    expect(selected).toHaveLength(1);
    expect(selected[0].key).toBe("ISSUE-2");
  });

  it("one issue per file", () => {
    const issues: SonarIssue[] = [
      makeIssue({ key: "ISSUE-1", rule: "python:S4790", file: "src/main.py", severity: "MAJOR", effortMin: 5 }),
      makeIssue({ key: "ISSUE-2", rule: "python:S1763", file: "src/main.py", severity: "MINOR", effortMin: 2 }),
      makeIssue({ key: "ISSUE-3", rule: "python:S5863", file: "src/util.py", severity: "MAJOR", effortMin: 5 }),
    ];

    const selected = selectCandidates(issues, {
      allow: ["python:S4790", "python:S1763", "python:S5863"],
      approvalOnly: [],
      forbidden: [],
      maxEffortMinutes: 30,
      openPrFiles: new Set(),
      known: new Set(),
    });

    expect(selected).toHaveLength(2);
    // ISSUE-1 (MAJOR) should be selected over ISSUE-2 (MINOR) for src/main.py
    expect(selected.find((i) => i.file === "src/main.py")?.key).toBe("ISSUE-1");
    expect(selected.find((i) => i.file === "src/util.py")?.key).toBe("ISSUE-3");
  });

  it("ranks by severity then effort", () => {
    const issues: SonarIssue[] = [
      makeIssue({ key: "ISSUE-A", rule: "python:S4790", file: "src/a.py", severity: "MAJOR", effortMin: 10 }),
      makeIssue({ key: "ISSUE-B", rule: "python:S1763", file: "src/b.py", severity: "BLOCKER", effortMin: 20 }),
      makeIssue({ key: "ISSUE-C", rule: "python:S5863", file: "src/c.py", severity: "MAJOR", effortMin: 5 }),
      makeIssue({ key: "ISSUE-D", rule: "python:S4790", file: "src/d.py", severity: "CRITICAL", effortMin: 15 }),
    ];

    const selected = selectCandidates(issues, {
      allow: ["python:S4790", "python:S1763", "python:S5863"],
      approvalOnly: [],
      forbidden: [],
      maxEffortMinutes: 30,
      openPrFiles: new Set(),
      known: new Set(),
    });

    // Order: BLOCKER (B) > CRITICAL (D) > MAJOR by effort (C=5, A=10)
    expect(selected.map((i) => i.key)).toEqual(["ISSUE-B", "ISSUE-D", "ISSUE-C", "ISSUE-A"]);
  });

  it("filters by max effort", () => {
    const issues: SonarIssue[] = [
      makeIssue({ key: "ISSUE-1", rule: "python:S4790", file: "src/main.py", severity: "MAJOR", effortMin: 10 }),
      makeIssue({ key: "ISSUE-2", rule: "python:S1763", file: "src/util.py", severity: "MAJOR", effortMin: 50 }), // Too much effort
    ];

    const selected = selectCandidates(issues, {
      allow: ["python:S4790", "python:S1763"],
      approvalOnly: [],
      forbidden: [],
      maxEffortMinutes: 30,
      openPrFiles: new Set(),
      known: new Set(),
    });

    expect(selected).toHaveLength(1);
    expect(selected[0].key).toBe("ISSUE-1");
  });

  it("skips known issues", () => {
    const issues: SonarIssue[] = [
      makeIssue({ key: "ISSUE-1", rule: "python:S4790", file: "src/main.py", severity: "MAJOR", effortMin: 5 }),
      makeIssue({ key: "ISSUE-2", rule: "python:S1763", file: "src/util.py", severity: "MAJOR", effortMin: 5 }),
    ];

    const selected = selectCandidates(issues, {
      allow: ["python:S4790", "python:S1763"],
      approvalOnly: [],
      forbidden: [],
      maxEffortMinutes: 30,
      openPrFiles: new Set(),
      known: new Set(["ISSUE-1"]), // ISSUE-1 already known
    });

    expect(selected).toHaveLength(1);
    expect(selected[0].key).toBe("ISSUE-2");
  });

  it("sorts unknown severities last", () => {
    const issues: SonarIssue[] = [
      makeIssue({ key: "ISSUE-A", rule: "python:S4790", file: "src/a.py", severity: "MAJOR", effortMin: 5 }),
      makeIssue({ key: "ISSUE-B", rule: "python:S1763", file: "src/b.py", severity: "UNKNOWN", effortMin: 5 }),
    ];

    const selected = selectCandidates(issues, {
      allow: ["python:S4790", "python:S1763"],
      approvalOnly: [],
      forbidden: [],
      maxEffortMinutes: 30,
      openPrFiles: new Set(),
      known: new Set(),
    });

    // MAJOR should come before UNKNOWN
    expect(selected.map((i) => i.key)).toEqual(["ISSUE-A", "ISSUE-B"]);
  });

  it("approval-only rule is eligible", () => {
    const issues: SonarIssue[] = [
      makeIssue({ key: "ISSUE-1", rule: "python:S4790", file: "src/main.py", severity: "MAJOR", effortMin: 5 }),
      makeIssue({ key: "ISSUE-2", rule: "python:S1763", file: "src/util.py", severity: "MAJOR", effortMin: 5 }), // approval-only
      makeIssue({ key: "ISSUE-3", rule: "python:S9999", file: "src/other.py", severity: "MAJOR", effortMin: 5 }), // Not allowed
    ];

    const selected = selectCandidates(issues, {
      allow: ["python:S4790"],
      approvalOnly: ["python:S1763"],
      forbidden: [],
      maxEffortMinutes: 30,
      openPrFiles: new Set(),
      known: new Set(),
    });

    expect(selected).toHaveLength(2);
    expect(selected.map((i) => i.key)).toEqual(["ISSUE-1", "ISSUE-2"]);
  });

  it("allow-list issues rank before approval-only", () => {
    const issues: SonarIssue[] = [
      makeIssue({ key: "ISSUE-A", rule: "python:S1763", file: "src/a.py", severity: "BLOCKER", effortMin: 5 }), // approval-only, high severity
      makeIssue({ key: "ISSUE-B", rule: "python:S4790", file: "src/b.py", severity: "MINOR", effortMin: 5 }), // allow-list, low severity
      makeIssue({ key: "ISSUE-C", rule: "python:S5863", file: "src/c.py", severity: "MAJOR", effortMin: 5 }), // approval-only
    ];

    const selected = selectCandidates(issues, {
      allow: ["python:S4790"],
      approvalOnly: ["python:S1763", "python:S5863"],
      forbidden: [],
      maxEffortMinutes: 30,
      openPrFiles: new Set(),
      known: new Set(),
    });

    // ISSUE-B (allow-list) comes first even though MINOR, then approval-only sorted by severity
    expect(selected.map((i) => i.key)).toEqual(["ISSUE-B", "ISSUE-A", "ISSUE-C"]);
  });
});

describe("scout", () => {
  it("integrates with sonar, github, and db", async () => {
    const issues: SonarIssue[] = [
      makeIssue({ key: "ISSUE-1", rule: "python:S4790", file: "src/main.py", severity: "MAJOR", effortMin: 5 }),
      makeIssue({ key: "ISSUE-2", rule: "python:S1763", file: "src/util.py", severity: "MAJOR", effortMin: 5 }),
      makeIssue({ key: "ISSUE-3", rule: "python:S9999", file: "src/other.py", severity: "MAJOR", effortMin: 5 }), // Not allowed
    ];

    const sonar: SonarClient = {
      searchIssues: vi.fn().mockResolvedValue(issues),
      issueStatus: vi.fn(),
      prAnalyzed: vi.fn(),
      gateStatus: vi.fn(),
      waitForGate: vi.fn(),
      debtMinutes: vi.fn(),
    };

    const github: GitHubClient = {
      findPr: vi.fn(),
      openPr: vi.fn(),
      mergePr: vi.fn(),
      addLabels: vi.fn(),
      openPrFiles: vi.fn().mockResolvedValue(new Set(["src/unrelated.py"])),
    };

    const db: Db = Object.create(null) as Db;

    const cfg = makeConfig();
    const nightId = "2025-01-01-0000";
    const log = {
      info: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      debug: vi.fn(),
    } as unknown as Logger;

    // Mock the db queries
    vi.spyOn(dbQueries, "activeFiles").mockResolvedValue(new Set<string>());
    vi.spyOn(dbQueries, "knownKeys").mockResolvedValue(new Set<string>());
    vi.spyOn(dbQueries, "enqueueIssues").mockResolvedValue(2);

    const result = await scout({
      sonar,
      github,
      db,
      cfg,
      nightId,
      log,
    });

    expect(result.found).toBe(3);
    expect(result.queued).toBe(2);

    // Test passed if we got here without errors
    expect(true).toBe(true);

    vi.restoreAllMocks();
  });
});
