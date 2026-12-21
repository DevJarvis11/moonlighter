export function renderDashboardPage(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Mission Control</title>
  <style>
    :root {
      --black: #000000;
      --graphite: #16151C;
      --ghost: #B9A7F5;
      --mist: #EEEAF8;
      --dusk: #8C87A0;
      --rose: #E39AB0;
    }

    * {
      margin: 0;
      padding: 0;
      box-sizing: border-box;
    }

    body {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Segoe UI Variable", system-ui, sans-serif;
      font-weight: 400;
      background-color: var(--black);
      color: var(--mist);
      min-height: 100vh;
      padding: 32px;
    }

    .mono, .file {
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
    }

    .tabular {
      font-variant-numeric: tabular-nums;
    }

    .container {
      max-width: 1120px;
      margin: 0 auto;
    }

    a {
      color: var(--ghost);
      text-decoration: none;
    }

    a:hover {
      text-decoration: underline;
    }

    :focus-visible {
      outline: 2px solid var(--ghost);
      outline-offset: 2px;
    }

    /* Header */
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 32px;
    }

    .title {
      font-size: 17px;
      font-weight: 600;
    }

    .status {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 15px;
    }

    .status-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--ghost);
    }

    .status-dot.running {
      animation: pulse 2s ease-in-out infinite;
    }

    .status-dot.stopped {
      background: var(--dusk);
    }

    @keyframes pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.4; }
    }

    @media (prefers-reduced-motion: reduce) {
      .status-dot.running {
        animation: none;
      }
    }

    .reconnecting {
      color: var(--dusk);
      font-size: 13px;
      margin-left: 8px;
    }

    /* Hero */
    .hero {
      font-size: 40px;
      margin-bottom: 24px;
      line-height: 1.2;
    }

    .hero-rule {
      font-size: 15px;
      color: var(--dusk);
      margin-top: 8px;
    }

    /* Grid */
    .grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 32px;
      margin-bottom: 32px;
    }

    @media (max-width: 860px) {
      .grid {
        grid-template-columns: 1fr;
      }
    }

    /* Bar */
    .bar-container {
      margin-bottom: 24px;
    }

    .bar-label {
      font-size: 13px;
      color: var(--dusk);
      margin-bottom: 8px;
    }

    .bar-track {
      height: 6px;
      background: var(--graphite);
      border-radius: 3px;
      overflow: hidden;
    }

    .bar-fill {
      height: 100%;
      background: var(--ghost);
      border-radius: 3px;
    }

    .bar-track.thin {
      height: 2px;
    }

    .bar-track.thin .bar-fill {
      height: 100%;
    }

    .bar-value {
      font-size: 13px;
      color: var(--mist);
      margin-top: 8px;
    }

    /* Counts */
    .counts {
      font-size: 15px;
      line-height: 1.6;
    }

    /* Timeline */
    .timeline {
      border-left: 1px solid var(--graphite);
      padding-left: 16px;
    }

    .timeline-item {
      margin-bottom: 12px;
      position: relative;
    }

    .timeline-item::before {
      content: "";
      position: absolute;
      left: -20px;
      top: 6px;
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--ghost);
    }

    .timeline-time {
      font-size: 13px;
      color: var(--dusk);
      margin-bottom: 4px;
      font-variant-numeric: tabular-nums;
    }

    .timeline-text {
      font-size: 15px;
    }

    /* PR Table */
    .pr-table {
      width: 100%;
      border-collapse: collapse;
    }

    .pr-table th {
      text-align: left;
      font-size: 13px;
      font-weight: 600;
      color: var(--dusk);
      padding: 8px 12px;
      border-bottom: 1px solid var(--graphite);
    }

    .pr-table td {
      font-size: 15px;
      padding: 8px 12px;
      border-bottom: 1px solid var(--graphite);
    }

    .pr-table tr:last-child td {
      border-bottom: none;
    }

    .pr-table .status-parked,
    .pr-table .status-failed {
      color: var(--rose);
    }

    .file {
      word-break: break-all;
    }

    @media (max-width: 600px) {
      .rule-col {
        display: none;
      }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="title">Mission Control</div>
      <div class="status">
        <span class="status-dot" id="status-dot"></span>
        <span id="status-text">Loading...</span>
        <span class="reconnecting" id="reconnecting" style="display: none;">Reconnecting</span>
      </div>
    </div>

    <div class="hero" id="hero">Loading...</div>
    <div class="hero-rule" id="hero-rule"></div>

    <div class="grid">
      <div class="left-column">
        <div class="bar-container" id="debt-bar">
          <div class="bar-label">Debt</div>
          <div class="bar-track" id="debt-track">
            <div class="bar-fill" id="debt-fill"></div>
          </div>
          <div class="bar-value" id="debt-value"></div>
        </div>

        <div class="bar-container" id="spend-bar">
          <div class="bar-label">Spend</div>
          <div class="bar-track thin" id="spend-track">
            <div class="bar-fill" id="spend-fill"></div>
          </div>
          <div class="bar-value" id="spend-value"></div>
        </div>

        <div class="counts" id="counts"></div>
      </div>

      <div class="right-column">
        <div class="timeline" id="timeline">Loading...</div>
      </div>
    </div>

    <div id="pr-section" style="display: none;">
      <div style="overflow-x: auto;">
        <table class="pr-table" id="pr-table">
          <thead>
            <tr>
              <th>PR</th>
              <th>File</th>
              <th class="rule-col">Rule</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody id="pr-body"></tbody>
        </table>
      </div>
    </div>
  </div>

  <script>
    const state = {
      night: { id: '', status: 'running', startedAt: new Date(), elapsedMin: 0, lastHeartbeatAt: null, budgetUsd: 0, hours: 0 },
      now: null,
      counts: { merged: 0, parked: 0, failed: 0, queued: 0 },
      debt: { before: 0, current: 0 },
      spend: { usd: 0, budgetUsd: 0 },
      prs: [],
      timeline: []
    };

    let reconnecting = false;

    function formatTime(date) {
      const d = new Date(date);
      const hours = d.getHours().toString().padStart(2, '0');
      const mins = d.getMinutes().toString().padStart(2, '0');
      return hours + ':' + mins;
    }

    function formatDuration(mins) {
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return h + ' h ' + m + ' min';
    }

    function render(s) {
      const dot = document.getElementById('status-dot');
      const statusText = document.getElementById('status-text');
      const hero = document.getElementById('hero');
      const heroRule = document.getElementById('hero-rule');
      const reconnectingEl = document.getElementById('reconnecting');

      // Status dot and text
      if (s.night.status === 'running') {
        dot.className = 'status-dot running';
        statusText.textContent = 'Running for ' + formatDuration(s.night.elapsedMin);
      } else {
        dot.className = 'status-dot stopped';
        statusText.textContent = 'Finished';
      }

      // Reconnecting state
      reconnectingEl.style.display = reconnecting ? 'inline' : 'none';

      // Hero (current job)
      if (s.now) {
        hero.textContent = s.now.step + ' on ' + s.now.file;
        heroRule.textContent = s.now.rule;
      } else {
        hero.textContent = 'Between jobs';
        heroRule.textContent = '';
      }

      // Debt bar
      const debtTrack = document.getElementById('debt-track');
      const debtFill = document.getElementById('debt-fill');
      const debtValue = document.getElementById('debt-value');
      if (s.debt.before > 0) {
        const paid = s.debt.before - s.debt.current;
        const pct = Math.max(0, Math.min(100, (paid / s.debt.before) * 100));
        debtFill.style.width = pct + '%';
        debtValue.textContent = 'Debt ' + s.debt.before + ' to ' + s.debt.current + ' minutes';
      } else {
        debtFill.style.width = '0%';
        debtValue.textContent = 'Debt not measured yet';
      }

      // Spend bar
      const spendTrack = document.getElementById('spend-track');
      const spendFill = document.getElementById('spend-fill');
      const spendValue = document.getElementById('spend-value');
      if (s.spend.budgetUsd > 0) {
        const pct = Math.max(0, Math.min(100, (s.spend.usd / s.spend.budgetUsd) * 100));
        spendFill.style.width = pct + '%';
        spendValue.textContent = '$' + s.spend.usd.toFixed(2) + ' of $' + s.spend.budgetUsd.toFixed(2);
      } else {
        spendFill.style.width = '0%';
        spendValue.textContent = '$' + s.spend.usd.toFixed(2) + ' spent';
      }

      // Counts
      const counts = document.getElementById('counts');
      counts.textContent = s.counts.merged + ' merged, ' + s.counts.parked + ' parked, ' + s.counts.failed + ' failed, ' + s.counts.queued + ' queued';

      // Timeline
      const timeline = document.getElementById('timeline');
      timeline.innerHTML = '';
      for (const item of s.timeline) {
        const div = document.createElement('div');
        div.className = 'timeline-item';
        div.innerHTML = '<div class="timeline-time tabular">' + formatTime(item.at) + '</div><div class="timeline-text">' + item.text + '</div>';
        timeline.appendChild(div);
      }

      // PR table
      const prSection = document.getElementById('pr-section');
      const prBody = document.getElementById('pr-body');
      prBody.innerHTML = '';
      if (s.prs.length > 0) {
        prSection.style.display = 'block';
        for (const pr of s.prs) {
          const tr = document.createElement('tr');
          const statusClass = pr.status === 'parked' || pr.status === 'failed' ? 'status-' + pr.status : '';
          tr.innerHTML = '<td><a href="' + pr.url + '" class="tabular">#' + pr.number + '</a></td>' +
                         '<td class="file">' + pr.file + '</td>' +
                         '<td class="rule-col">' + pr.rule + '</td>' +
                         '<td class="' + statusClass + '">' + pr.status + '</td>';
          prBody.appendChild(tr);
        }
      } else {
        prSection.style.display = 'none';
      }
    }

    // Initial render
    render(state);

    // Connect to SSE
    const es = new EventSource('/api/stream');

    es.onmessage = (e) => {
      reconnecting = false;
      try {
        const s = JSON.parse(e.data);
        render(s);
      } catch (err) {
        console.error('Failed to parse state:', err);
      }
    };

    es.onerror = () => {
      reconnecting = true;
      render(state);
    };
  </script>
</body>
</html>`;
}
