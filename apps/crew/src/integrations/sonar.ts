import type { Config, SonarIssue } from "@moonlighter/shared";
import { getJson, type FetchLike } from "./http.js";
import { fetch as undiciFetch } from "undici";

const SONAR_BASE_URL = "https://sonarcloud.io";

export interface SonarClient {
  searchIssues(): Promise<SonarIssue[]>;
  issueStatus(key: string): Promise<"OPEN" | "CONFIRMED" | "CLOSED" | "RESOLVED" | "REOPENED">;
  prAnalyzed(prNumber: number, sha: string): Promise<boolean>;
  gateStatus(prNumber: number): Promise<{ status: "OK" | "ERROR" | "NONE"; conditions: unknown[] }>;
  waitForGate(
    prNumber: number,
    sha: string,
    opts: { intervalMs: number; timeoutMs: number; sleep?: (ms: number) => Promise<void>; now?: () => number }
  ): Promise<{ result: "OK" | "ERROR" | "timeout"; conditions: unknown[] }>;
  debtMinutes(): Promise<number>;
}

/**
 * Parse effort strings like "20min", "1h", "1h30min", "2d" to minutes.
 * 1d = 8h = 480 min.
 */
function parseEffort(effort: string | undefined): number {
  if (!effort) return 0;
  let totalMinutes = 0;
  const regex = /(\d+)(d|h|min)/g;
  let match;
  while ((match = regex.exec(effort)) !== null) {
    const value = parseInt(match[1], 10);
    const unit = match[2];
    if (unit === "d") {
      totalMinutes += value * 480;
    } else if (unit === "h") {
      totalMinutes += value * 60;
    } else {
      totalMinutes += value;
    }
  }
  return totalMinutes;
}

/**
 * Extract file path from component key by stripping project prefix.
 */
function extractFile(component: string, projectKey: string): string {
  const prefix = `${projectKey}:`;
  return component.startsWith(prefix) ? component.slice(prefix.length) : component;
}

export function createSonar(cfg: Config, fetchImpl: FetchLike = undiciFetch as FetchLike): SonarClient {
  const headers = {
    Authorization: `Bearer ${cfg.secrets.sonarToken}`,
  };
  const projectKey = cfg.target.sonarProjectKey;

  async function searchIssues(): Promise<SonarIssue[]> {
    const all: SonarIssue[] = [];
    let page = 1;
    const pageSize = 500;
    let total: number | undefined;
    let hasMore = true;
    while (hasMore) {
      const url = new URL(`${SONAR_BASE_URL}/api/issues/search`);
      url.searchParams.set("componentKeys", projectKey);
      url.searchParams.set("organization", cfg.target.sonarOrganization);
      url.searchParams.set("resolved", "false");
      url.searchParams.set("ps", String(pageSize));
      url.searchParams.set("p", String(page));
      const data = (await getJson(url.toString(), headers, fetchImpl)) as {
        issues: Array<{
          key: string;
          rule: string;
          component: string;
          line?: number;
          message: string;
          effort?: string;
          severity: string;
        }>;
        paging: { total: number };
      };
      for (const issue of data.issues) {
        all.push({
          key: issue.key,
          rule: issue.rule,
          component: issue.component,
          file: extractFile(issue.component, projectKey),
          line: issue.line ?? 0,
          message: issue.message,
          effortMin: parseEffort(issue.effort),
          severity: issue.severity,
        });
      }
      total = data.paging.total;
      hasMore = data.issues.length > 0 && all.length < total;
      if (hasMore) page++;
    }
    return all;
  }

  async function issueStatus(key: string): Promise<"OPEN" | "CONFIRMED" | "CLOSED" | "RESOLVED" | "REOPENED"> {
    const url = new URL(`${SONAR_BASE_URL}/api/issues/search`);
    url.searchParams.set("issues", key);
    const data = (await getJson(url.toString(), headers, fetchImpl)) as {
      issues: Array<{ status: string }>;
    };
    if (data.issues.length === 0) {
      throw new Error(`SonarQube issue not found: ${key}`);
    }
    return data.issues[0].status as "OPEN" | "CONFIRMED" | "CLOSED" | "RESOLVED" | "REOPENED";
  }

  async function prAnalyzed(prNumber: number, sha: string): Promise<boolean> {
    const url = new URL(`${SONAR_BASE_URL}/api/project_pull_requests/list`);
    url.searchParams.set("project", projectKey);
    const data = (await getJson(url.toString(), headers, fetchImpl)) as {
      pullRequests: Array<{
        key: string;
        analysisDate?: string;
        commit: { sha: string };
      }>;
    };
    const pr = data.pullRequests.find((p) => p.key === String(prNumber));
    if (!pr) return false;
    if (!pr.analysisDate) return false;
    return pr.commit.sha === sha;
  }

  async function gateStatus(prNumber: number): Promise<{ status: "OK" | "ERROR" | "NONE"; conditions: unknown[] }> {
    const url = new URL(`${SONAR_BASE_URL}/api/qualitygates/project_status`);
    url.searchParams.set("projectKey", projectKey);
    url.searchParams.set("pullRequest", String(prNumber));
    const data = (await getJson(url.toString(), headers, fetchImpl)) as {
      projectStatus: {
        status: string;
        conditions?: unknown[];
      };
    };
    return {
      status: data.projectStatus.status as "OK" | "ERROR" | "NONE",
      conditions: data.projectStatus.conditions ?? [],
    };
  }

  async function waitForGate(
    prNumber: number,
    sha: string,
    opts: { intervalMs: number; timeoutMs: number; sleep?: (ms: number) => Promise<void>; now?: () => number }
  ): Promise<{ result: "OK" | "ERROR" | "timeout"; conditions: unknown[] }> {
    const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const now = opts.now ?? (() => Date.now());
    const deadline = now() + opts.timeoutMs;

    while (now() < deadline) {
      const analyzed = await prAnalyzed(prNumber, sha);
      if (analyzed) {
        const status = await gateStatus(prNumber);
        if (status.status === "OK") {
          return { result: "OK", conditions: status.conditions };
        }
        if (status.status === "ERROR") {
          return { result: "ERROR", conditions: status.conditions };
        }
      }
      await sleep(opts.intervalMs);
    }

    return { result: "timeout", conditions: [] };
  }

  async function debtMinutes(): Promise<number> {
    const url = new URL(`${SONAR_BASE_URL}/api/measures/component`);
    url.searchParams.set("component", projectKey);
    url.searchParams.set("metricKeys", "sqale_index");
    const data = (await getJson(url.toString(), headers, fetchImpl)) as {
      component: {
        measures: Array<{ metric: string; value: string }>;
      };
    };
    const measure = data.component.measures.find((m) => m.metric === "sqale_index");
    return measure ? parseInt(measure.value, 10) : 0;
  }

  return {
    searchIssues,
    issueStatus,
    prAnalyzed,
    gateStatus,
    waitForGate,
    debtMinutes,
  };
}
