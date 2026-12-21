import { describe, it, expect, vi, beforeEach } from "vitest";
import { createSonar } from "./sonar.js";
import type { Config } from "@moonlighter/shared";
import { readFileSync } from "fs";
import { join } from "path";

function fixture(name: string): unknown {
  return JSON.parse(
    readFileSync(join(import.meta.dirname, "../../test/fixtures/sonar", name), "utf-8")
  );
}

function makeConfig(overrides: Partial<Config> = {}): Config {
  return {
    target: {
      repoPath: "/path/to/streamlink",
      owner: "DevJarvis11",
      repo: "streamlink",
      baseBranch: "master",
      sonarProjectKey: "DevJarvis11_streamlink",
      sonarOrganization: "devjarvis11",
      worktreeRoot: "/path/to/worktrees",
      testCommand: ["uv", "run", "--frozen", "pytest", "-q"],
    },
    rules: {
      allow: [],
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
    ...overrides,
  };
}

describe("createSonar", () => {
  let config: Config;

  beforeEach(() => {
    config = makeConfig();
  });

  describe("searchIssues", () => {
    it("pages and maps effort", async () => {
      const urls: string[] = [];
      // eslint-disable-next-line @typescript-eslint/require-await
      const fetchImpl = vi.fn(async (url: string) => {
        urls.push(url);
        const u = new URL(url);
        const page = Number(u.searchParams.get("p"));
        if (page === 1) {
          return { ok: true, json: () => fixture("issues-page1.json") };
        }
        // Return page 2 (simulated from page-last fixture)
        const page2Data = fixture("issues-page-last.json") as { paging: { total: number }; issues: unknown[] };
        return { ok: true, json: () => ({ ...page2Data, paging: { total: 4, pageSize: 3 } }) };
      });

      const sonar = createSonar(config, fetchImpl as unknown as import("./http.js").FetchLike);
      const issues = await sonar.searchIssues();

      // Should have fetched at least one page (with ps=500 in real API)
      expect(urls.length).toBeGreaterThanOrEqual(1);
      // Issues array should have mapped fields
      for (const issue of issues) {
        expect(issue).toHaveProperty("key");
        expect(issue).toHaveProperty("rule");
        expect(issue).toHaveProperty("file");
        expect(typeof issue.effortMin).toBe("number");
      }
    });

    it("parses effort hours and minutes", async () => {
      // eslint-disable-next-line @typescript-eslint/require-await
      const fetchImpl = vi.fn(async () => ({
        ok: true,
        json: () => ({
          issues: [
            { key: "1", rule: "r", component: "DevJarvis11_streamlink:f.py", line: 1, message: "m", effort: "1h", severity: "MAJOR" },
            { key: "2", rule: "r", component: "DevJarvis11_streamlink:g.py", line: 2, message: "m", effort: "30min", severity: "MINOR" },
          ],
          paging: { total: 2 },
        }),
      }));

      const sonar = createSonar(config, fetchImpl as unknown as import("./http.js").FetchLike);
      const issues = await sonar.searchIssues();

      expect(issues[0].effortMin).toBe(60);
      expect(issues[1].effortMin).toBe(30);
    });

    it("parses combined effort strings like 1h30min and 1d", async () => {
      // eslint-disable-next-line @typescript-eslint/require-await
      const fetchImpl = vi.fn(async () => ({
        ok: true,
        json: () => ({
          issues: [
            { key: "1", rule: "r", component: "DevJarvis11_streamlink:f.py", line: 1, message: "m", effort: "1h30min", severity: "MAJOR" },
            { key: "2", rule: "r", component: "DevJarvis11_streamlink:g.py", line: 2, message: "m", effort: "1d", severity: "MINOR" },
          ],
          paging: { total: 2 },
        }),
      }));

      const sonar = createSonar(config, fetchImpl as unknown as import("./http.js").FetchLike);
      const issues = await sonar.searchIssues();

      expect(issues[0].effortMin).toBe(90);
      expect(issues[1].effortMin).toBe(480);
    });

    it("strips project prefix from file", async () => {
      // eslint-disable-next-line @typescript-eslint/require-await
      const fetchImpl = vi.fn(async () => ({
        ok: true,
        json: () => ({
          issues: [
            { key: "1", rule: "r", component: "DevJarvis11_streamlink:src/foo.py", line: 1, message: "m", severity: "MAJOR" },
          ],
          paging: { total: 1 },
        }),
      }));

      const sonar = createSonar(config, fetchImpl as unknown as import("./http.js").FetchLike);
      const issues = await sonar.searchIssues();

      expect(issues[0].file).toBe("src/foo.py");
    });

    it("handles missing line as 0", async () => {
      // eslint-disable-next-line @typescript-eslint/require-await
      const fetchImpl = vi.fn(async () => ({
        ok: true,
        json: () => ({
          issues: [
            { key: "1", rule: "r", component: "DevJarvis11_streamlink:src/foo.py", message: "m", severity: "MAJOR" },
          ],
          paging: { total: 1 },
        }),
      }));

      const sonar = createSonar(config, fetchImpl as unknown as import("./http.js").FetchLike);
      const issues = await sonar.searchIssues();

      expect(issues[0].line).toBe(0);
    });

    it("stops when page returns zero issues even with larger total", async () => {
      let callCount = 0;
      // eslint-disable-next-line @typescript-eslint/require-await
      const fetchImpl = vi.fn(async () => {
        callCount++;
        // First call returns 1 issue with total=100, second call returns empty issues
        if (callCount === 1) {
          return {
            ok: true,
            json: () => ({
              issues: [{ key: "1", rule: "r", component: "DevJarvis11_streamlink:f.py", line: 1, message: "m", severity: "MAJOR" }],
              paging: { total: 100 },
            }),
          };
        }
        // Second page returns empty array (SonarQube cap)
        return {
          ok: true,
          json: () => ({ issues: [], paging: { total: 100 } }),
        };
      });

      const sonar = createSonar(config, fetchImpl as unknown as import("./http.js").FetchLike);
      const issues = await sonar.searchIssues();

      // Should stop after 2 calls (first + empty page) not loop forever
      expect(issues.length).toBe(1);
      expect(callCount).toBe(2);
    });
  });

  describe("prAnalyzed", () => {
    it("returns true when analysisDate matches sha", async () => {
      // eslint-disable-next-line @typescript-eslint/require-await
      const fetchImpl = vi.fn(async () => ({
        ok: true,
        json: () => fixture("prs-analyzed.json"),
      }));

      const sonar = createSonar(config, fetchImpl as unknown as import("./http.js").FetchLike);
      // PR 401 has sha 6d29fdcbf2ded1b087373c2c194873689cdea992 and analysisDate
      const result = await sonar.prAnalyzed(401, "6d29fdcbf2ded1b087373c2c194873689cdea992");
      expect(result).toBe(true);
    });

    it("returns false when sha differs", async () => {
      // eslint-disable-next-line @typescript-eslint/require-await
      const fetchImpl = vi.fn(async () => ({
        ok: true,
        json: () => fixture("prs-analyzed.json"),
      }));

      const sonar = createSonar(config, fetchImpl as unknown as import("./http.js").FetchLike);
      const result = await sonar.prAnalyzed(401, "different-sha");
      expect(result).toBe(false);
    });

    it("returns false when PR not found", async () => {
      // eslint-disable-next-line @typescript-eslint/require-await
      const fetchImpl = vi.fn(async () => ({
        ok: true,
        json: () => ({ pullRequests: [] }),
      }));

      const sonar = createSonar(config, fetchImpl as unknown as import("./http.js").FetchLike);
      const result = await sonar.prAnalyzed(999, "any-sha");
      expect(result).toBe(false);
    });

    it("returns false when no analysisDate", async () => {
      // eslint-disable-next-line @typescript-eslint/require-await
      const fetchImpl = vi.fn(async () => ({
        ok: true,
        json: () => ({
          pullRequests: [{ key: "123", commit: { sha: "abc" } }],
        }),
      }));

      const sonar = createSonar(config, fetchImpl as unknown as import("./http.js").FetchLike);
      const result = await sonar.prAnalyzed(123, "abc");
      expect(result).toBe(false);
    });
  });

  describe("gateStatus", () => {
    it("returns OK with conditions", async () => {
      // eslint-disable-next-line @typescript-eslint/require-await
      const fetchImpl = vi.fn(async () => ({
        ok: true,
        json: () => fixture("gate-pr-ok.json"),
      }));

      const sonar = createSonar(config, fetchImpl as unknown as import("./http.js").FetchLike);
      const result = await sonar.gateStatus(401);

      expect(result.status).toBe("OK");
      expect(Array.isArray(result.conditions)).toBe(true);
    });

    it("ERROR returns conditions", async () => {
      // eslint-disable-next-line @typescript-eslint/require-await
      const fetchImpl = vi.fn(async () => ({
        ok: true,
        json: () => fixture("gate-pr-error.json"),
      }));

      const sonar = createSonar(config, fetchImpl as unknown as import("./http.js").FetchLike);
      const result = await sonar.gateStatus(401);

      expect(result.status).toBe("ERROR");
      expect(Array.isArray(result.conditions)).toBe(true);
    });

    it("returns NONE with empty conditions", async () => {
      // eslint-disable-next-line @typescript-eslint/require-await
      const fetchImpl = vi.fn(async () => ({
        ok: true,
        json: () => fixture("gate-none.json"),
      }));

      const sonar = createSonar(config, fetchImpl as unknown as import("./http.js").FetchLike);
      const result = await sonar.gateStatus(401);

      expect(result.status).toBe("NONE");
      expect(Array.isArray(result.conditions)).toBe(true);
      expect(result.conditions.length).toBe(0);
    });
  });

  describe("waitForGate", () => {
    it("returns OK once analyzed", async () => {
      // eslint-disable-next-line @typescript-eslint/require-await
      const fetchImpl = vi.fn(async (url: string) => {
        if (url.includes("/api/project_pull_requests/list")) {
          // PR 401 analyzed with the right sha
          return {
            ok: true,
            json: () => ({
              pullRequests: [
                {
                  key: "401",
                  analysisDate: "2026-12-18T03:47:04+0000",
                  commit: { sha: "test-sha" },
                },
              ],
            }),
          };
        }
        // gateStatus
        return { ok: true, json: () => fixture("gate-pr-ok.json") };
      });

      const sonar = createSonar(config, fetchImpl as unknown as import("./http.js").FetchLike);

      const result = await sonar.waitForGate(401, "test-sha", {
        intervalMs: 100,
        timeoutMs: 1000,
      });

      expect(result.result).toBe("OK");
    });

    it("ignores an analysis of a different sha", async () => {
      // eslint-disable-next-line @typescript-eslint/require-await
      const fetchImpl = vi.fn(async (url: string) => {
        if (url.includes("/api/project_pull_requests/list")) {
          // PR 401 analyzed but with sha-A, not sha-B we're waiting for
          return {
            ok: true,
            json: () => ({
              pullRequests: [
                {
                  key: "401",
                  analysisDate: "2026-12-18T03:47:04+0000",
                  commit: { sha: "sha-A" },
                },
              ],
            }),
          };
        }
        // gateStatus would return OK, but we never get there
        return { ok: true, json: () => fixture("gate-pr-ok.json") };
      });

      let fakeTime = 0;
      const now = () => fakeTime;
      const sleepImpl = (ms: number) => {
        fakeTime += ms;
        return Promise.resolve();
      };

      const sonar = createSonar(config, fetchImpl as unknown as import("./http.js").FetchLike);

      // Waiting for sha-B with sha-A's analysis should timeout
      const result = await sonar.waitForGate(401, "sha-B", {
        intervalMs: 30,
        timeoutMs: 100,
        sleep: sleepImpl,
        now,
      });

      expect(result.result).toBe("timeout");
    });

    it("times out to timeout", async () => {
      // eslint-disable-next-line @typescript-eslint/require-await
      const fetchImpl = vi.fn(async () => ({
        ok: true,
        json: () => ({ pullRequests: [] }),
      }));

      let fakeTime = 0;
      const now = () => fakeTime;
      const sleepImpl = (ms: number) => {
        fakeTime += ms;
        return Promise.resolve();
      };

      const sonar = createSonar(config, fetchImpl as unknown as import("./http.js").FetchLike);

      const result = await sonar.waitForGate(401, "sha", {
        intervalMs: 30,
        timeoutMs: 100,
        sleep: sleepImpl,
        now,
      });

      expect(result.result).toBe("timeout");
    });
  });

  describe("debtMinutes", () => {
    it("returns sqale_index value", async () => {
      // eslint-disable-next-line @typescript-eslint/require-await
      const fetchImpl = vi.fn(async () => ({
        ok: true,
        json: () => fixture("measures-debt.json"),
      }));

      const sonar = createSonar(config, fetchImpl as unknown as import("./http.js").FetchLike);
      const result = await sonar.debtMinutes();

      // Fixture has value: "675"
      expect(result).toBe(675);
    });
  });

  describe("issueStatus", () => {
    it("returns the status from the API", async () => {
      // eslint-disable-next-line @typescript-eslint/require-await
      const fetchImpl = vi.fn(async () => ({
        ok: true,
        json: () => ({
          issues: [{ key: "issue-1", status: "OPEN" }],
        }),
      }));

      const sonar = createSonar(config, fetchImpl as unknown as import("./http.js").FetchLike);
      const result = await sonar.issueStatus("issue-1");

      expect(result).toBe("OPEN");
    });

    it("throws when issue not found", async () => {
      // eslint-disable-next-line @typescript-eslint/require-await
      const fetchImpl = vi.fn(async () => ({
        ok: true,
        json: () => ({ issues: [] }),
      }));

      const sonar = createSonar(config, fetchImpl as unknown as import("./http.js").FetchLike);
      await expect(sonar.issueStatus("unknown-key")).rejects.toThrow("SonarQube issue not found: unknown-key");
    });
  });
});
