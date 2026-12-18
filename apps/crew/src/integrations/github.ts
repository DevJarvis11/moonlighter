import type { Config } from "@moonlighter/shared";
import { requestJson, type FetchLike, HttpError } from "./http.js";
import { fetch as undiciFetch } from "undici";

export interface GitHubClient {
  findPr(branch: string): Promise<{ number: number; state: string; merged: boolean } | null>;
  openPr(opts: { branch: string; title: string; body: string }): Promise<number>;
  mergePr(number: number, sha: string): Promise<"merged" | "already_merged" | "conflict" | "not_mergeable">;
  addLabels(number: number, labels: string[]): Promise<void>;
  openPrFiles(): Promise<Set<string>>;
}

export function createGitHub(cfg: Config, fetchImpl?: FetchLike): GitHubClient {
  // Use provided fetch or default to undici fetch
  const fetchFn = fetchImpl ?? (undiciFetch as FetchLike);

  const baseUrl = "https://api.github.com";
  const { owner, repo, baseBranch } = cfg.target;
  const ghToken = cfg.secrets.ghToken;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${ghToken}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };

  const url = (path: string) => `${baseUrl}${path}`;

  // Define findPr as a local function (not using 'this')
  async function findPr(branch: string): Promise<{ number: number; state: string; merged: boolean } | null> {
    const result = (await requestJson(
      "GET",
      url(`/repos/${owner}/${repo}/pulls?head=${encodeURIComponent(`${owner}:${branch}`)}&state=all`),
      headers,
      undefined,
      fetchFn
    )) as { number: number; state: string; merged_at: string | null }[];

    if (!Array.isArray(result) || result.length === 0) {
      return null;
    }

    const pr = result[0];
    return {
      number: pr.number,
      state: pr.state,
      merged: pr.merged_at !== null,
    };
  }

  return {
    findPr,

    async openPr(opts: { branch: string; title: string; body: string }): Promise<number> {
      // First, check if PR already exists (idempotent)
      const existing = await findPr(opts.branch);
      if (existing) {
        return existing.number;
      }

      // Create new PR
      const result = (await requestJson(
        "POST",
        url(`/repos/${owner}/${repo}/pulls`),
        headers,
        {
          head: opts.branch,
          base: baseBranch,
          title: opts.title,
          body: opts.body,
        },
        fetchFn
      )) as { number: number };

      return result.number;
    },

    async mergePr(number: number, sha: string): Promise<"merged" | "already_merged" | "conflict" | "not_mergeable"> {
      // First, get PR status to check if already merged
      const pr = (await requestJson(
        "GET",
        url(`/repos/${owner}/${repo}/pulls/${String(number)}`),
        headers,
        undefined,
        fetchFn
      )) as { merged_at: string | null };

      if (pr.merged_at !== null) {
        return "already_merged";
      }

      // Try to merge
      try {
        await requestJson(
          "PUT",
          url(`/repos/${owner}/${repo}/pulls/${String(number)}/merge`),
          headers,
          {
            merge_method: "squash",
            sha,
          },
          fetchFn
        );
        return "merged";
      } catch (err) {
        // Check if this is an HttpError before accessing status
        if (err instanceof HttpError) {
          if (err.status === 405 || err.status === 409) {
            return "conflict";
          }
          if (err.status === 422) {
            return "not_mergeable";
          }
        }
        throw err;
      }
    },

    async addLabels(number: number, labels: string[]): Promise<void> {
      await requestJson(
        "POST",
        url(`/repos/${owner}/${repo}/issues/${String(number)}/labels`),
        headers,
        { labels },
        fetchFn
      );
    },

    async openPrFiles(): Promise<Set<string>> {
      // Get all open PRs
      const prs = (await requestJson(
        "GET",
        url(`/repos/${owner}/${repo}/pulls?state=open&per_page=100`),
        headers,
        undefined,
        fetchFn
      )) as { number: number; head: { ref: string } }[];

      // Filter to night/ branches
      const nightPrs = prs.filter((pr) => pr.head.ref.startsWith("night/"));

      // Fetch files for each PR
      const files = new Set<string>();
      for (const pr of nightPrs) {
        const filesResult = (await requestJson(
          "GET",
          url(`/repos/${owner}/${repo}/pulls/${String(pr.number)}/files?per_page=100`),
          headers,
          undefined,
          fetchFn
        )) as { filename: string }[];

        for (const file of filesResult) {
          files.add(file.filename);
        }
      }

      return files;
    },
  };
}
