import type { SonarIssue, Config } from "@moonlighter/shared";
import type { SonarClient } from "../integrations/sonar.js";
import type { GitHubClient } from "../integrations/github.js";
import type { Db } from "@moonlighter/db";
import { knownKeys, activeFiles, enqueueIssues } from "@moonlighter/db";
import { matchesGlob } from "node:path";
import type { Logger } from "pino";

/**
 * Severity order: BLOCKER > CRITICAL > MAJOR > MINOR > INFO.
 * Unknown severities sort last (treated as lower than INFO).
 */
const SEVERITY_ORDER: Record<string, number> = {
  BLOCKER: 5,
  CRITICAL: 4,
  MAJOR: 3,
  MINOR: 2,
  INFO: 1,
};

function getSeverityOrder(severity: string): number {
  return SEVERITY_ORDER[severity] ?? 0;
}

/**
 * Pure function to select candidate issues based on filtering criteria.
 * 
 * Keeps an issue only if:
 * - Its rule is in the allowlist
 * - Its file matches no forbidden glob
 * - Its effort ≤ maxEffortMinutes
 * - Its file has no open crew PR (not in openPrFiles)
 * - Its key isn't already known (not in known)
 * - At most one issue per file per night
 * 
 * Sort: severity descending (BLOCKER > CRITICAL > MAJOR > MINOR > INFO),
 * then effort ascending, then key ascending.
 */
export function selectCandidates(
  issues: SonarIssue[],
  ctx: {
    allow: string[];
    approvalOnly: string[];
    forbidden: string[];
    maxEffortMinutes: number;
    openPrFiles: Set<string>;
    known: Set<string>;
  }
): SonarIssue[] {
  const allowSet = new Set(ctx.allow);
  const approvalOnlySet = new Set(ctx.approvalOnly);
  const maxEffort = ctx.maxEffortMinutes;

  // Filter issues
  const filtered = issues.filter((issue) => {
    // Rule must be allowed or approval-only
    if (!allowSet.has(issue.rule) && !approvalOnlySet.has(issue.rule)) {
      return false;
    }

    // File must not match forbidden globs
    for (const glob of ctx.forbidden) {
      if (matchesGlob(issue.file, glob)) {
        return false;
      }
    }

    // Effort must be within limit (effortMin is in minutes)
    if (issue.effortMin > maxEffort) {
      return false;
    }

    // File must not have an open crew PR
    if (ctx.openPrFiles.has(issue.file)) {
      return false;
    }

    // Key must not be known
    if (ctx.known.has(issue.key)) {
      return false;
    }

    return true;
  });

  // Sort: allow-list first, then approval-only; within each group: severity descending, then effort ascending, then key ascending
  const sorted = filtered.sort((a, b) => {
    const aAllow = allowSet.has(a.rule);
    const bAllow = allowSet.has(b.rule);
    // Allow-list items come first
    if (aAllow !== bAllow) {
      return aAllow ? -1 : 1;
    }
    const sevA = getSeverityOrder(a.severity);
    const sevB = getSeverityOrder(b.severity);
    if (sevA !== sevB) {
      return sevB - sevA; // Descending (higher severity first)
    }
    if (a.effortMin !== b.effortMin) {
      return a.effortMin - b.effortMin; // Ascending
    }
    return a.key.localeCompare(b.key); // Ascending
  });

  // Select at most one issue per file
  const seenFiles = new Set<string>();
  const selected: SonarIssue[] = [];
  for (const issue of sorted) {
    if (!seenFiles.has(issue.file)) {
      seenFiles.add(issue.file);
      selected.push(issue);
    }
  }

  return selected;
}

/**
 * Scout: fetch issues from SonarQube, filter candidates, and queue them.
 * 
 * Flow:
 * 1. issues = await sonar.searchIssues()
 * 2. open = await github.openPrFiles() ∪ await activeFiles(db)
 * 3. known = await knownKeys(db)
 * 4. select candidates using selectCandidates
 * 5. queued = await enqueueIssues(db, nightId, selected)
 * 6. log one info line { found, eligible: selected.length, queued }
 * 7. return { found, queued }
 */
export async function scout(deps: {
  sonar: SonarClient;
  github: GitHubClient;
  db: Db;
  cfg: Config;
  nightId: string;
  log: Logger;
}): Promise<{ found: number; queued: number }> {
  const { sonar, github, db, cfg, nightId, log } = deps;

  // Fetch all issues from SonarQube
  const issues = await sonar.searchIssues();

  // Get files with open PRs from GitHub and active files from DB
  const ghOpenFiles = await github.openPrFiles();
  const dbActiveFiles = await activeFiles(db);
  const openPrFiles = new Set<string>([...ghOpenFiles, ...dbActiveFiles]);

  // Get known issue keys from DB
  const known = await knownKeys(db);

  // Select candidates
  const selected = selectCandidates(issues, {
    allow: cfg.rules.allow,
    approvalOnly: cfg.rules.approvalOnly,
    forbidden: cfg.limits.forbiddenPaths,
    maxEffortMinutes: cfg.limits.maxEffortMinutes,
    openPrFiles,
    known,
  });

  // Queue issues to DB
  const queued = await enqueueIssues(db, nightId, selected);

  // Log info line
  log.info({ found: issues.length, eligible: selected.length, queued }, "scout completed");

  return { found: issues.length, queued };
}
