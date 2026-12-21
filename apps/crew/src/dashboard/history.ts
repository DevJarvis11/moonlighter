export interface HistoryRows {
  nights: Array<{ id: string; startedAt: Date; endedAt: Date | null; status: string }>; // newest first
  summaries: Array<{ nightId: string; data: unknown }>; // night.finished event data
  items: Array<{ issueKey: string; rule: string; file: string; status: string; prNumber: number | null; parkReason: string | null; effortMin: number; nightId: string; updatedAt: Date }>;
}

export interface DashboardHistory {
  totals: { nights: number; merged: number; awaitingApproval: number; parked: number; debtReducedMin: number; costUsd: number };
  nights: Array<{ id: string; status: string; startedAt: Date; endedAt: Date | null; durationMin: number | null;
                  merged: number; parked: number; failed: number; costUsd: number | null;
                  debtBefore: number | null; debtAfter: number | null; stoppedBy: string | null }>;
  prs: Array<{ number: number; url: string; issueKey: string; file: string; rule: string; status: string; awaitingApproval: boolean; nightId: string }>;
  queued: Array<{ issueKey: string; rule: string; file: string; effortMin: number }>;
}

export function buildHistory(rows: HistoryRows, cfg: { target: { owner: string; repo: string } }): DashboardHistory {
  // Build a map of summaries by nightId
  const summaryByNightId = new Map<string, unknown>();
  for (const summary of rows.summaries) {
    summaryByNightId.set(summary.nightId, summary.data);
  }

  // Process nights
  const nights: DashboardHistory["nights"] = [];
  let debtReducedMin = 0;
  let totalCostUsd = 0;

  for (const night of rows.nights) {
    const summary = summaryByNightId.get(night.id) as Record<string, unknown> | undefined;
    
    let merged: number;
    let parked: number;
    let failed: number;
    let costUsd: number | null = null;
    let debtBefore: number | null = null;
    let debtAfter: number | null = null;
    let stoppedBy: string | null = null;

    if (summary) {
      merged = typeof summary["merged"] === "number" ? summary["merged"] : 0;
      parked = typeof summary["parked"] === "number" ? summary["parked"] : 0;
      failed = typeof summary["failed"] === "number" ? summary["failed"] : 0;
      costUsd = typeof summary["costUsd"] === "number" ? summary["costUsd"] : null;
      debtBefore = typeof summary["debtBefore"] === "number" ? summary["debtBefore"] : null;
      // debtAfter < 0 means unknown -> null
      debtAfter = typeof summary["debtAfter"] === "number" && summary["debtAfter"] >= 0 ? summary["debtAfter"] : null;
      stoppedBy = typeof summary["stoppedBy"] === "string" ? summary["stoppedBy"] : null;
    } else {
      // No summary (running or crashed): count from items
      const nightItems = rows.items.filter((i) => i.nightId === night.id);
      merged = nightItems.filter((i) => i.status === "merged").length;
      parked = nightItems.filter((i) => i.status === "parked").length;
      failed = nightItems.filter((i) => i.status === "failed").length;
    }

    // Compute duration
    let durationMin: number | null = null;
    if (night.endedAt !== null) {
      const ms = night.endedAt.getTime() - night.startedAt.getTime();
      durationMin = Math.round(ms / 60000);
    }

    // Compute debt reduction for this night
    if (debtBefore !== null && debtAfter !== null) {
      const reduced = Math.max(0, debtBefore - debtAfter);
      debtReducedMin += reduced;
    }

    // Add to total cost
    if (costUsd !== null) {
      totalCostUsd += costUsd;
    }

    nights.push({
      id: night.id,
      status: night.status,
      startedAt: night.startedAt,
      endedAt: night.endedAt,
      durationMin,
      merged,
      parked,
      failed,
      costUsd,
      debtBefore,
      debtAfter,
      stoppedBy,
    });
  }

  // Compute totals from items
  let totalMerged = 0;
  let totalParked = 0;
  let totalAwaitingApproval = 0;

  for (const item of rows.items) {
    if (item.status === "merged") {
      totalMerged++;
    } else if (item.status === "parked") {
      if (item.parkReason?.startsWith("awaiting approval")) {
        totalAwaitingApproval++;
      } else {
        totalParked++;
      }
    }
  }

  // Build PRs: items with a prNumber, newest updatedAt first
  const prs: DashboardHistory["prs"] = rows.items
    .filter((item) => item.prNumber !== null)
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
    .map((item) => ({
      number: item.prNumber as number,
      url: `https://github.com/${cfg.target.owner}/${cfg.target.repo}/pull/${String(item.prNumber)}`,
      issueKey: item.issueKey,
      file: item.file,
      rule: item.rule,
      status: item.status,
      awaitingApproval: item.parkReason?.startsWith("awaiting approval") ?? false,
      nightId: item.nightId,
    }));

  // Build queued: items with status "queued", smallest effort first
  const queued: DashboardHistory["queued"] = rows.items
    .filter((item) => item.status === "queued")
    .sort((a, b) => a.effortMin - b.effortMin)
    .map((item) => ({
      issueKey: item.issueKey,
      rule: item.rule,
      file: item.file,
      effortMin: item.effortMin,
    }));

  return {
    totals: {
      nights: rows.nights.length,
      merged: totalMerged,
      awaitingApproval: totalAwaitingApproval,
      parked: totalParked,
      debtReducedMin,
      costUsd: totalCostUsd,
    },
    nights,
    prs,
    queued,
  };
}
