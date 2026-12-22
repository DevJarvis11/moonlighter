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
    lastActivityAt: Date | null;
    budgetUsd: number;
    hours: number;
  };
  now: {
    issueKey: string;
    file: string;
    rule: string;
    step: string;
    phase: string;
    stepIndex: number;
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
    awaitingApproval: boolean;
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
        lastActivityAt: null,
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
  let lastActivityAt: Date | null = null;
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
      lastActivityAt = lastActivityAt === null ? event.at : new Date(Math.max(lastActivityAt.getTime(), event.at.getTime()));
    } else if (event.kind === "tirion.finished" || event.kind === "omega.spend") {
      if (typeof data["costUsd"] === "number") {
        totalSpend += data["costUsd"];
      }
    } else if (event.kind === "item.merged") {
      if (event.workItemId !== null) {
        mergedItemIds.add(event.workItemId);
      }
      lastActivityAt = lastActivityAt === null ? event.at : new Date(Math.max(lastActivityAt.getTime(), event.at.getTime()));
    }
    // Update lastActivityAt for all events
    lastActivityAt = lastActivityAt === null ? event.at : new Date(Math.max(lastActivityAt.getTime(), event.at.getTime()));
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
    } else if (event.kind === "night.continued") {
      text = "Night resumed after a restart";
    } else if (event.kind === "item.parked") {
      const workItemId = event.workItemId;
      const item = items.find((i) => i.id === workItemId);
      const reason = data["reason"];
      const file = item?.file;
      if (typeof reason === "string") {
        if (typeof file === "string") {
          if (reason.startsWith("awaiting approval")) {
            const prNumber = data["prNumber"];
            if (typeof prNumber === "number") {
              text = `Ready for your approval: PR #${String(prNumber)}`;
            } else {
              text = `Parked ${file}: ${reason}`;
            }
          } else {
            text = `Parked ${file}: ${reason}`;
          }
        } else {
          // Fallback: use issueKey from data if available
          const issueKey = data["issueKey"];
          if (typeof issueKey === "string") {
            text = `Parked ${issueKey}: ${reason}`;
          }
        }
      }
    } else if (event.kind === "item.requeued") {
      const workItemId = event.workItemId;
      const item = items.find((i) => i.id === workItemId);
      const file = item?.file;
      if (typeof file === "string") {
        text = `Quality gate failed on ${file}, retrying`;
      } else {
        const issueKey = data["issueKey"];
        if (typeof issueKey === "string") {
          text = `Quality gate failed on ${issueKey}, retrying`;
        }
      }
    } else if (event.kind === "item.failed") {
      const workItemId = event.workItemId;
      const item = items.find((i) => i.id === workItemId);
      const reason = data["reason"];
      const file = item?.file;
      if (typeof reason === "string" && typeof file === "string") {
        text = `Failed ${file}: ${reason}`;
      } else {
        const issueKey = data["issueKey"];
        if (typeof reason === "string" && typeof issueKey === "string") {
          text = `Failed ${issueKey}: ${reason}`;
        }
      }
    } else if (event.kind === "debt.measured") {
      const debt = data["debt"];
      if (typeof debt === "number") {
        text = `Debt measured: ${String(debt)} minutes`;
      }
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
      awaitingApproval: item.status === "parked" && (item.parkReason?.startsWith("awaiting approval") ?? false),
    }));

  // Compute current job
  const inProgressItem = items.find((i) => i.status === "in_progress");
  let nowJob: DashboardState["now"] = null;

  if (inProgressItem) {
    // Find checkpoints for this item and pick the one with highest superstep
    // (if tie, pick the one with most completedNodeIds)
    const itemCheckpoints = checkpoints.filter((c) => c.workItemId === inProgressItem.id);
    let cp: typeof itemCheckpoints[0] | undefined;
    if (itemCheckpoints.length > 0) {
      const maxSuperstep = Math.max(...itemCheckpoints.map((c) => c.superstep));
      const atMaxSuperstep = itemCheckpoints.filter((c) => c.superstep === maxSuperstep);
      cp = atMaxSuperstep.reduce(
        (best, curr) =>
          curr.completedNodeIds.length > best.completedNodeIds.length ? curr : best,
        atMaxSuperstep[0],
      );
    }
    const phase = cp ? currentPhase(cp.completedNodeIds) : "prepare";
    const step = phaseToStep(phase);
    const phases = ["prepare", "fix", "verify", "review", "open_pr", "gate", "merge"];
    const stepIndex = phases.indexOf(phase);
    nowJob = {
      issueKey: inProgressItem.issueKey,
      file: inProgressItem.file,
      rule: inProgressItem.rule,
      step,
      phase,
      stepIndex,
    };
  }

  return {
    night: {
      id: night.id,
      status: night.status,
      startedAt: night.startedAt,
      elapsedMin,
      lastHeartbeatAt,
      lastActivityAt,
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

export function currentPhase(completedNodeIds: string[]): string {
  // Workflow order: the first of these not in completedNodeIds is the current phase
  const workflow = ["prepare", "fix", "verify", "review", "decide_review", "open_pr", "gate", "merge", "final"];
  for (const node of workflow) {
    if (!completedNodeIds.includes(node)) {
      // Map "decide_review" to "review" and "final" to "merge"
      if (node === "decide_review") return "review";
      if (node === "final") return "merge";
      return node;
    }
  }
  // All nodes completed
  return "merge";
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
