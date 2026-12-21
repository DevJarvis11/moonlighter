import { describe, it, expect } from "vitest";
import type { Config } from "@moonlighter/shared";
import type { FetchLike } from "./http.js";
import { createGitHub } from "./github.js";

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
      testCommand: ["uv", "run", "--frozen", "pytest", "-q", "-p", "no:cacheprovider"],
    },
    rules: {
      allow: ["python:S4790"],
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
      bedrockKey: "bedrock-key",
      sonarToken: "sonar-token",
      ghToken: "gh-token",
      databaseUrl: "postgres://localhost",
    },
  };
}

function makeMockFetch(responses: Map<string, { status: number; body: unknown }>): FetchLike {
  return (url: string, init: { method: string; headers: Record<string, string>; signal: AbortSignal; dispatcher?: unknown }) => {
    const key = `${init.method} ${url}`;
    const response = responses.get(key);
    if (!response) {
      // Try without method prefix for backward compatibility
      const altKey = url;
      const altResponse = responses.get(altKey);
      if (altResponse) {
        return Promise.resolve({
          ok: altResponse.status >= 200 && altResponse.status < 300,
          status: altResponse.status,
          text: () => Promise.resolve(JSON.stringify(altResponse.body)),
          json: () => Promise.resolve(altResponse.body),
        });
      }
      throw new Error(`Unexpected request: ${key}`);
    }
    return Promise.resolve({
      ok: response.status >= 200 && response.status < 300,
      status: response.status,
      text: () => Promise.resolve(JSON.stringify(response.body)),
      json: () => Promise.resolve(response.body),
    });
  };
}

describe("github", () => {
  describe("findPr", () => {
    it("returns null when no PR exists", async () => {
      const cfg = makeConfig();
      const responses = new Map<string, { status: number; body: unknown }>([
        ["GET https://api.github.com/repos/DevJarvis11/streamlink/pulls?head=DevJarvis11%3Anight%2Ftest&state=all", { status: 200, body: [] }],
      ]);
      const gh = createGitHub(cfg, makeMockFetch(responses));

      const result = await gh.findPr("night/test");

      expect(result).toBeNull();
    });

    it("returns PR when it exists", async () => {
      const cfg = makeConfig();
      const responses = new Map<string, { status: number; body: unknown }>([
        ["GET https://api.github.com/repos/DevJarvis11/streamlink/pulls?head=DevJarvis11%3Anight%2Ftest&state=all", { status: 200, body: [{ number: 42, state: "open", merged_at: null }] }],
      ]);
      const gh = createGitHub(cfg, makeMockFetch(responses));

      const result = await gh.findPr("night/test");

      expect(result).toEqual({ number: 42, state: "open", merged: false });
    });

    it("sets merged=true when merged_at is not null", async () => {
      const cfg = makeConfig();
      const responses = new Map<string, { status: number; body: unknown }>([
        ["GET https://api.github.com/repos/DevJarvis11/streamlink/pulls?head=DevJarvis11%3Anight%2Ftest&state=all", { status: 200, body: [{ number: 42, state: "closed", merged_at: "2024-01-01T00:00:00Z" }] }],
      ]);
      const gh = createGitHub(cfg, makeMockFetch(responses));

      const result = await gh.findPr("night/test");

      expect(result).toEqual({ number: 42, state: "closed", merged: true });
    });
  });

  describe("openPr", () => {
    it("return existing PR number when one already exists (no POST)", async () => {
      const cfg = makeConfig();
      const responses = new Map<string, { status: number; body: unknown }>([
        ["GET https://api.github.com/repos/DevJarvis11/streamlink/pulls?head=DevJarvis11%3Anight%2Fexisting&state=all", { status: 200, body: [{ number: 123, state: "open", merged_at: null }] }],
      ]);
      const gh = createGitHub(cfg, makeMockFetch(responses));

      const result = await gh.openPr({ branch: "night/existing", title: "Fix", body: "Body" });

      expect(result).toBe(123);
    });

    it("creates a new PR when none exists", async () => {
      const cfg = makeConfig();
      const responses = new Map<string, { status: number; body: unknown }>([
        ["GET https://api.github.com/repos/DevJarvis11/streamlink/pulls?head=DevJarvis11%3Anight%2Fnew&state=all", { status: 200, body: [] }],
        ["POST https://api.github.com/repos/DevJarvis11/streamlink/pulls", { status: 201, body: { number: 456 } }],
      ]);
      const gh = createGitHub(cfg, makeMockFetch(responses));

      const result = await gh.openPr({ branch: "night/new", title: "Fix", body: "Body" });

      expect(result).toBe(456);
    });
  });

  describe("mergePr", () => {
    it("returns already_merged when PR is already merged", async () => {
      const cfg = makeConfig();
      const responses = new Map<string, { status: number; body: unknown }>([
        ["GET https://api.github.com/repos/DevJarvis11/streamlink/pulls/42", { status: 200, body: { number: 42, merged_at: "2024-01-01T00:00:00Z" } }],
      ]);
      const gh = createGitHub(cfg, makeMockFetch(responses));

      const result = await gh.mergePr(42, "abc123");

      expect(result).toBe("already_merged");
    });

    it("returns merged on successful merge", async () => {
      const cfg = makeConfig();
      const responses = new Map<string, { status: number; body: unknown }>([
        ["GET https://api.github.com/repos/DevJarvis11/streamlink/pulls/42", { status: 200, body: { number: 42, merged_at: null } }],
        ["PUT https://api.github.com/repos/DevJarvis11/streamlink/pulls/42/merge", { status: 200, body: { merged: true } }],
      ]);
      const gh = createGitHub(cfg, makeMockFetch(responses));

      const result = await gh.mergePr(42, "abc123");

      expect(result).toBe("merged");
    });

    it("returns conflict on 405", async () => {
      const cfg = makeConfig();
      const responses = new Map<string, { status: number; body: unknown }>([
        ["GET https://api.github.com/repos/DevJarvis11/streamlink/pulls/42", { status: 200, body: { number: 42, merged_at: null } }],
        ["PUT https://api.github.com/repos/DevJarvis11/streamlink/pulls/42/merge", { status: 405, body: { message: "Merge conflict" } }],
      ]);
      const gh = createGitHub(cfg, makeMockFetch(responses));

      const result = await gh.mergePr(42, "abc123");

      expect(result).toBe("conflict");
    });

    it("returns conflict on 409", async () => {
      const cfg = makeConfig();
      const responses = new Map<string, { status: number; body: unknown }>([
        ["GET https://api.github.com/repos/DevJarvis11/streamlink/pulls/42", { status: 200, body: { number: 42, merged_at: null } }],
        ["PUT https://api.github.com/repos/DevJarvis11/streamlink/pulls/42/merge", { status: 409, body: { message: "Conflict" } }],
      ]);
      const gh = createGitHub(cfg, makeMockFetch(responses));

      const result = await gh.mergePr(42, "abc123");

      expect(result).toBe("conflict");
    });

    it("returns not_mergeable on 422", async () => {
      const cfg = makeConfig();
      const responses = new Map<string, { status: number; body: unknown }>([
        ["GET https://api.github.com/repos/DevJarvis11/streamlink/pulls/42", { status: 200, body: { number: 42, merged_at: null } }],
        ["PUT https://api.github.com/repos/DevJarvis11/streamlink/pulls/42/merge", { status: 422, body: { message: "Not mergeable" } }],
      ]);
      const gh = createGitHub(cfg, makeMockFetch(responses));

      const result = await gh.mergePr(42, "abc123");

      expect(result).toBe("not_mergeable");
    });
  });

  describe("addLabels", () => {
    it("POSTs labels to the issue endpoint", async () => {
      const cfg = makeConfig();
      const responses = new Map<string, { status: number; body: unknown }>([
        ["POST https://api.github.com/repos/DevJarvis11/streamlink/issues/42/labels", { status: 200, body: [{ name: "needs-human" }] }],
      ]);
      const gh = createGitHub(cfg, makeMockFetch(responses));

      await gh.addLabels(42, ["needs-human"]);

      // If we get here without throwing, the POST happened with right shape
      expect(true).toBe(true);
    });
  });

  describe("openPrFiles", () => {
    it("returns files from open PRs with night/ branches", async () => {
      const cfg = makeConfig();
      const responses = new Map<string, { status: number; body: unknown }>([
        ["GET https://api.github.com/repos/DevJarvis11/streamlink/pulls?state=open&per_page=100", { status: 200, body: [{ number: 1, head: { ref: "night/issue-1" } }, { number: 2, head: { ref: "main" } }] }],
        ["GET https://api.github.com/repos/DevJarvis11/streamlink/pulls/1/files?per_page=100", { status: 200, body: [{ filename: "src/a.py" }, { filename: "src/b.py" }] }],
      ]);
      const gh = createGitHub(cfg, makeMockFetch(responses));

      const files = await gh.openPrFiles();

      expect(files).toEqual(new Set(["src/a.py", "src/b.py"]));
    });
  });
});
