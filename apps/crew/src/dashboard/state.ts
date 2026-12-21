// Types for dashboard rows and state

export interface DashboardConfig {
  target: { owner: string; repo: string };
}

export interface DashboardRows {
  night: {
    id: string;
    startedAt: Date;
    endedAt: Date | null;
    status: string;
  } | null;
  items: Array<{
    id: number;
    issueKey: string;
    rule: string;
    file: string;
    status: string;
    prNumber: number | null;
    effortMin: number;
    parkReason: string | null;
  }>;
  events: Array<{
    kind: string;
    data: unknown;
    workItemId: number | null;
    at: Date;
  }>;
  checkpoints: Array<{
    workItemId: number;
    phase: string;
    superstep: number;
    completedNodeIds: string[];
  }>;
}

export interface DashboardState {
  night: {
    id: string;
    status: string;
    startedAt: Date;
    elapsedMin: number;
    lastHeartbeatAt: Date | null;
    budgetUsd: number;
    hours: number;
  };
  now: {
    issueKey: string;
    file: string;
    rule: string;
    step: string;
  } | null;
  counts: {
    merged: number;
    parked: number;
    awaitingApproval: number;
    failed: number;
    queued: number;
  };
  debt: {
    before: number;
    current: number;
  };
  spend: {
    usd: number;
    budgetUsd: number;
  };
  prs: Array<{
    number: number;
    url: string;
    issueKey: string;
    file: string;
    rule: string;
    status: string;
  }>;
  timeline: Array<{
    at: Date;
    text: string;
  }>;
}

export function buildDashboardState(
  rows: DashboardRows,
  cfg: DashboardConfig,
  now: Date
): DashboardState {
  const { night, items, events: nightEvents, checkpoints } = rows;

  // If no night, return minimal state
  if (!night) {
    return {
      night: {
        id: "",
        status: "finished",
        startedAt: now,
        elapsedMin: 0,
        lastHeartbeatAt: null,
        budgetUsd: 0,
        hours: 0,
      },
      now: null,
      counts: { merged: 0, parked: 0, awaitingApproval: 0, failed: 0, queued: 0 },
      debt: { before: 0, current: 0 },
      spend: { usd: 0, budgetUsd: 0 },
      prs: [],
      timeline: [],
    };
  }

  // Compute elapsed minutes
  const elapsedMs = now.getTime() - night.startedAt.getTime();
  const elapsedMin = Math.floor(elapsedMs / 60000);

  // Parse events
  let debtBefore = 0;
  let debtAfter: number | null = null;
  let budgetUsd = 0;
  let hours = 7;
  let lastHeartbeatAt: Date | null = null;
  let totalSpend = 0;
  let debtMeasured = false;

  // Track merged items for running debt calculation
  const mergedItemIds = new Set<number>();

  for (const event of nightEvents) {
    const data = event.data as Record<string, unknown>;

    if (event.kind === "night.started") {
      if (typeof data["budgetUsd"] === "number") {
        budgetUsd = data["budgetUsd"];
      }
      if (typeof data["hours"] === "number") {
        hours = data["hours"];
      }
    } else if (event.kind === "night.finished") {
      if (typeof data["debtBefore"] === "number") {
        debtBefore = data["debtBefore"];
      }
      if (typeof data["debtAfter"] === "number" && data["debtAfter"] >= 0) {
        debtAfter = data["debtAfter"];
      }
    } else if (event.kind === "night.continued") {
      if (typeof data["budgetUsd"] === "number") {
        budgetUsd = data["budgetUsd"];
      }
      if (typeof data["hours"] === "number") {
        hours = data["hours"];
      }
    } else if (event.kind === "debt.measured") {
      if (!debtMeasured && typeof data["debt"] === "number") {
        debtBefore = data["debt"];
        debtMeasured = true;
      }
    } else if (event.kind === "heartbeat") {
      lastHeartbeatAt = event.at;
    } else if (event.kind === "tirion.finished" || event.kind === "omega.spend") {
      if (typeof data["costUsd"] === "number") {
        totalSpend += data["costUsd"];
      }
    } else if (event.kind === "item.merged") {
      if (event.workItemId !== null) {
        mergedItemIds.add(event.workItemId);
      }
    }
  }

  // Compute current debt
  let debtCurrent: number;
  if (debtAfter !== null) {
    // Night finished: use debtAfter
    debtCurrent = debtAfter;
  } else {
    // Night running: subtract effort of merged items
    const mergedEffort = items
      .filter((i) => mergedItemIds.has(i.id))
      .reduce((sum, i) => sum + i.effortMin, 0);
    debtCurrent = Math.max(0, debtBefore - mergedEffort);
  }

  // Build timeline (skip heartbeats)
  const timeline: Array<{ at: Date; text: string }> = [];
  for (const event of nightEvents) {
    const data = event.data as Record<string, unknown>;

    let text: string | null = null;

    if (event.kind === "night.started") {
      text = "Night started";
    } else if (event.kind === "pr.opened") {
      const prNumber = data["prNumber"];
      if (typeof prNumber === "number") {
        text = `Opened PR #${String(prNumber)}`;
      }
    } else if (event.kind === "item.merged") {
      const prNumber = data["prNumber"];
      if (typeof prNumber === "number") {
        text = `Merged PR #${String(prNumber)}`;
      }
    } else if (event.kind === "tirion.finished") {
      const workItemId = event.workItemId;
      const item = items.find((i) => i.id === workItemId);
      const costUsd = data["costUsd"];
      if (item && typeof costUsd === "number") {
        text = `Tirion finished ${item.file} ($${costUsd.toFixed(2)})`;
      }
    } else if (event.kind === "postmerge") {
      const passed = data["passed"];
      if (passed === true) {
        text = "Post-merge tests passed";
      } else if (passed === false) {
        text = "Post-merge tests failed, reverting";
      }
    } else if (event.kind === "baseline") {
      text = "Baseline tests passed";
    } else if (event.kind === "night.finished") {
      text = "Night finished";
    }

    if (text) {
      timeline.push({ at: event.at, text });
    }
  }

  // Compute counts
  const counts = {
    merged: items.filter((i) => i.status === "merged").length,
    parked: items.filter((i) => i.status === "parked" && !i.parkReason?.startsWith("awaiting approval")).length,
    awaitingApproval: items.filter((i) => i.status === "parked" && i.parkReason?.startsWith("awaiting approval")).length,
    failed: items.filter((i) => i.status === "failed").length,
    queued: items.filter((i) => i.status === "queued").length,
  };

  // Build PRs
  const prs: DashboardState["prs"] = items
    .filter((item) => item.prNumber !== null)
    .map((item) => ({
      number: item.prNumber as number,
      url: `https://github.com/${cfg.target.owner}/${cfg.target.repo}/pull/${String(item.prNumber)}`,
      issueKey: item.issueKey,
      file: item.file,
      rule: item.rule,
      status: item.status,
    }));

  // Compute current job
  const inProgressItem = items.find((i) => i.status === "in_progress");
  let nowJob: DashboardState["now"] = null;

  if (inProgressItem) {
    const cp = checkpoints.find((c) => c.workItemId === inProgressItem.id);
    const step = cp ? phaseToStep(cp.phase) : "Unknown";
    nowJob = {
      issueKey: inProgressItem.issueKey,
      file: inProgressItem.file,
      rule: inProgressItem.rule,
      step,
    };
  }

  return {
    night: {
      id: night.id,
      status: night.status,
      startedAt: night.startedAt,
      elapsedMin,
      lastHeartbeatAt,
      budgetUsd,
      hours,
    },
    now: nowJob,
    counts,
    debt: { before: debtBefore, current: debtCurrent },
    spend: { usd: totalSpend, budgetUsd },
    prs,
    timeline,
  };
}

function phaseToStep(phase: string): string {
  switch (phase) {
    case "prepare":
      return "Preparing worktree";
    case "fix":
      return "Tirion is fixing";
    case "verify":
      return "Checking the diff and tests";
    case "review":
      return "Reviewer agent reading";
    case "open_pr":
      return "Opening PR";
    case "gate":
      return "Waiting for SonarQube";
    case "merge":
      return "Merging";
    default:
      return "Unknown";
  }
}
