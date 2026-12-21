/**
 * Mission Control v2 "How it works" tab
 * Provides HTML, CSS, and JS for three interactive demos
 */

export function explainerHtml(): string {
  return `<section id="how">
  <h2>How Moonlighter works</h2>
  <p>Every night an Omega agent crew takes open SonarQube issues from the target repository and fixes them one at a time. Tirion makes every code change. Nothing is merged until SonarQube's pull-request quality gate passes the exact commit. The three demos below show one real fix, the bad fixes the crew refuses, and what happens when you pull the plug.</p>

  <div class="demo-section" id="demo1">
    <h3>One issue, start to finish</h3>
    <div class="stage-track">
      <div class="stage-line"></div>
      <div class="packet-dot" id="packetDot"></div>
      <button class="stage-node" data-stage="1" aria-label="Stage 1: Scout"><span class="stage-dot"></span><span class="stage-label">Scout</span></button>
      <button class="stage-node" data-stage="2" aria-label="Stage 2: Fix"><span class="stage-dot"></span><span class="stage-label">Fix</span></button>
      <button class="stage-node" data-stage="3" aria-label="Stage 3: Verify"><span class="stage-dot"></span><span class="stage-label">Verify</span></button>
      <button class="stage-node" data-stage="4" aria-label="Stage 4: Review"><span class="stage-dot"></span><span class="stage-label">Review</span></button>
      <button class="stage-node" data-stage="5" aria-label="Stage 5: Pull request"><span class="stage-dot"></span><span class="stage-label">Pull request</span></button>
      <button class="stage-node" data-stage="6" aria-label="Stage 6: Quality gate"><span class="stage-dot"></span><span class="stage-label">Quality gate</span></button>
      <button class="stage-node" data-stage="7" aria-label="Stage 7: Merge"><span class="stage-dot"></span><span class="stage-label">Merge</span></button>
      <button class="stage-node" data-stage="8" aria-label="Stage 8: Post-merge check"><span class="stage-dot"></span><span class="stage-label">Post-merge check</span></button>
    </div>
    <div class="stage-detail-panel">
      <div class="stage-detail" data-stage="1">
        <h4>Scout</h4>
        <p class="stage-who">Code and the SonarQube API</p>
        <p class="stage-what-label">What happens</p>
        <p class="stage-what">Reads open issues, keeps only allowed rules and small fixes outside forbidden paths, skips files that already have an open PR, and queues them smallest first.</p>
        <p class="stage-why-label">Why</p>
        <p class="stage-why">Small, well-defined issues are the ones a model can fix safely overnight.</p>
        <p class="stage-status">Queued: python:S4790 in vinhlongtv.py, effort 30 min</p>
      </div>
      <div class="stage-detail" data-stage="2" hidden>
        <h4>Fix</h4>
        <p class="stage-who">Tirion, headless</p>
        <p class="stage-what-label">What happens</p>
        <p class="stage-what">Gets a prompt naming the exact rule, file, line and message, plus the rule's fix recipe: for S4790, add usedforsecurity=False and never change the algorithm.</p>
        <p class="stage-why-label">Why</p>
        <p class="stage-why">Every code change goes through Tirion, in its own git worktree and branch night/&lt;issue key&gt;."</p>
        <pre class="diff-display"><code><span class="diff-line del">-        dthash = md5(dtstr.encode()).hexdigest()</span>
<span class="diff-line add">+        dthash = md5(dtstr.encode(), usedforsecurity=False).hexdigest()</span>
<span class="diff-line del">-            "X-SFD-Key": md5(key_access.encode()).hexdigest(),</span>
<span class="diff-line add">+            "X-SFD-Key": md5(key_access.encode(), usedforsecurity=False).hexdigest(),</span></code></pre>
        <p class="stage-status">Tirion changed 2 lines</p>
      </div>
      <div class="stage-detail" data-stage="3" hidden>
        <h4>Verify</h4>
        <p class="stage-who">Diff guard and related tests</p>
        <p class="stage-what-label">What happens</p>
        <p class="stage-what">Rejects empty diffs, more than 3 files or 40 lines, forbidden paths, suppression comments and removed yield statements, then runs the tests for the changed file.</p>
        <p class="stage-why-label">Why</p>
        <p class="stage-why">Tests alone missed silent bad fixes in the model bake-off.</p>
        <pre class="diff-display"><code><span class="diff-line del">-        dthash = md5(dtstr.encode()).hexdigest()</span>
<span class="diff-line add">+        dthash = md5(dtstr.encode(), usedforsecurity=False).hexdigest()</span>
<span class="diff-line del">-            "X-SFD-Key": md5(key_access.encode()).hexdigest(),</span>
<span class="diff-line add">+            "X-SFD-Key": md5(key_access.encode(), usedforsecurity=False).hexdigest(),</span></code></pre>
        <p class="stage-status">Diff guard passed, related tests passed</p>
      </div>
      <div class="stage-detail" data-stage="4" hidden>
        <h4>Review</h4>
        <p class="stage-who">Omega reviewer agent on GLM 5</p>
        <p class="stage-what-label">What happens</p>
        <p class="stage-what">Reads the diff with 25 lines of context and returns approve or reject with one sentence. An answer it cannot parse counts as a reject.</p>
        <p class="stage-why-label">Why</p>
        <p class="stage-why">A second opinion that looks for behaviour changes, not style.</p>
        <pre class="diff-display"><code><span class="diff-line del">-        dthash = md5(dtstr.encode()).hexdigest()</span>
<span class="diff-line add">+        dthash = md5(dtstr.encode(), usedforsecurity=False).hexdigest()</span>
<span class="diff-line del">-            "X-SFD-Key": md5(key_access.encode()).hexdigest(),</span>
<span class="diff-line add">+            "X-SFD-Key": md5(key_access.encode(), usedforsecurity=False).hexdigest(),</span></code></pre>
        <p class="stage-status">Reviewer: approve</p>
      </div>
      <div class="stage-detail" data-stage="5" hidden>
        <h4>Pull request</h4>
        <p class="stage-who">GitHub</p>
        <p class="stage-what-label">What happens</p>
        <p class="stage-what">Pushes the branch and opens the PR, or reuses the PR that already exists for that branch.</p>
        <p class="stage-why-label">Why</p>
        <p class="stage-why">Re-running this step after a crash never opens a second PR.</p>
        <pre class="diff-display"><code><span class="diff-line del">-        dthash = md5(dtstr.encode()).hexdigest()</span>
<span class="diff-line add">+        dthash = md5(dtstr.encode(), usedforsecurity=False).hexdigest()</span>
<span class="diff-line del">-            "X-SFD-Key": md5(key_access.encode()).hexdigest(),</span>
<span class="diff-line add">+            "X-SFD-Key": md5(key_access.encode(), usedforsecurity=False).hexdigest(),</span></code></pre>
        <p class="stage-status">Opened PR #3</p>
      </div>
      <div class="stage-detail" data-stage="6" hidden>
        <h4>Quality gate</h4>
        <p class="stage-who">SonarQube Cloud</p>
        <p class="stage-what-label">What happens</p>
        <p class="stage-what">Waits until SonarQube has analysed the pushed commit, then reads the PR quality gate for that exact commit.</p>
        <p class="stage-why-label">Why</p>
        <p class="stage-why">This is the merge rule: no OK from SonarQube, no merge.</p>
        <pre class="diff-display"><code><span class="diff-line del">-        dthash = md5(dtstr.encode()).hexdigest()</span>
<span class="diff-line add">+        dthash = md5(dtstr.encode(), usedforsecurity=False).hexdigest()</span>
<span class="diff-line del">-            "X-SFD-Key": md5(key_access.encode()).hexdigest(),</span>
<span class="diff-line add">+            "X-SFD-Key": md5(key_access.encode(), usedforsecurity=False).hexdigest(),</span></code></pre>
        <p class="stage-status">Quality gate: OK</p>
      </div>
      <div class="stage-detail" data-stage="7" hidden>
        <h4>Merge</h4>
        <p class="stage-who">Gatekeeper</p>
        <p class="stage-what-label">What happens</p>
        <p class="stage-what">Gate OK: squash-merge with the expected commit. Gate ERROR: the gate's failed conditions go back to Tirion, up to 3 attempts, then the issue is parked for a human. Rules marked approval-only are labelled awaiting-approval instead of merged.</p>
        <p class="stage-why-label">Why</p>
        <p class="stage-why">Risky rules still get fixed overnight, but a person merges them.</p>
        <pre class="diff-display"><code><span class="diff-line del">-        dthash = md5(dtstr.encode()).hexdigest()</span>
<span class="diff-line add">+        dthash = md5(dtstr.encode(), usedforsecurity=False).hexdigest()</span>
<span class="diff-line del">-            "X-SFD-Key": md5(key_access.encode()).hexdigest(),</span>
<span class="diff-line add">+            "X-SFD-Key": md5(key_access.encode(), usedforsecurity=False).hexdigest(),</span></code></pre>
        <p class="stage-status">Merged PR #3</p>
      </div>
      <div class="stage-detail" data-stage="8" hidden>
        <h4>Post-merge check</h4>
        <p class="stage-who">Full test suite on main</p>
        <p class="stage-what-label">What happens</p>
        <p class="stage-what">Runs the whole suite after each merge and opens a revert PR if it fails.</p>
        <p class="stage-why-label">Why</p>
        <p class="stage-why">main stays green even if something slipped through.</p>
        <pre class="diff-display"><code><span class="diff-line del">-        dthash = md5(dtstr.encode()).hexdigest()</span>
<span class="diff-line add">+        dthash = md5(dtstr.encode(), usedforsecurity=False).hexdigest()</span>
<span class="diff-line del">-            "X-SFD-Key": md5(key_access.encode()).hexdigest(),</span>
<span class="diff-line add">+            "X-SFD-Key": md5(key_access.encode(), usedforsecurity=False).hexdigest(),</span></code></pre>
        <p class="stage-status">Post-merge tests passed</p>
      </div>
    </div>
    <div class="stage-controls">
      <button class="btn" id="prevBtn" aria-label="Previous stage">Previous</button>
      <button class="btn btn-primary" id="playBtn" aria-label="Play auto-advance">Play</button>
      <button class="btn" id="nextBtn" aria-label="Next stage">Next</button>
    </div>
    <p class="pr-info">Example: PR #3 on DevJarvis11/streamlink, file src/streamlink/plugins/vinhlongtv.py, rule python:S4790, SonarQube message "Make sure that hashing data is safe here.", merged on 21 Dec 2026.</p>
  </div>

  <div class="demo-section" id="demo2">
    <h3>Bad fixes it refuses</h3>
    <p class="demo-intro">Before writing any code, 5 real issues were given to 8 models. Every model made at least one fix that still passed the tests but was wrong. Pick one to see which check stops it.</p>
    <div class="bad-fix-layout">
      <div class="bad-fix-cards">
        <button class="bad-fix-card" data-fix="1" aria-label="Swapped md5 for sha256">
          <span class="card-title">Swapped md5 for sha256</span>
          <span class="card-desc">The VK plugin's server expects md5, so the plugin breaks.</span>
          <span class="card-stopped">Stopped by: Fix recipe and Reviewer agent</span>
        </button>
        <button class="bad-fix-card" data-fix="2" aria-label="Deleted a yield">
          <span class="card-title">Deleted a yield</span>
          <span class="card-desc">A generator silently becomes a plain function.</span>
          <span class="card-stopped">Stopped by: Diff guard</span>
        </button>
        <button class="bad-fix-card" data-fix="3" aria-label="Python 3.11-only regex">
          <span class="card-title">Python 3.11-only regex</span>
          <span class="card-desc">streamlink still supports Python 3.10.</span>
          <span class="card-stopped">Stopped by: Approval-only rule</span>
        </button>
        <button class="bad-fix-card" data-fix="4" aria-label="Reported success, changed nothing">
          <span class="card-title">Reported success, changed nothing</span>
          <span class="card-desc">Exit code 0 and an empty diff.</span>
          <span class="card-stopped">Stopped by: Diff guard</span>
        </button>
        <button class="bad-fix-card" data-fix="5" aria-label="Weakened a test">
          <span class="card-title">Weakened a test</span>
          <span class="card-desc">Made a test pass instead of fixing the code.</span>
          <span class="card-stopped">Stopped by: Reviewer agent</span>
        </button>
      </div>
      <div class="check-chain">
        <div class="check-node" data-check="1"><span class="check-label">Rule allowlist</span></div>
        <div class="check-node" data-check="2"><span class="check-label">Fix recipe</span></div>
        <div class="check-node" data-check="3"><span class="check-label">Diff guard</span></div>
        <div class="check-node" data-check="4"><span class="check-label">Related tests</span></div>
        <div class="check-node" data-check="5"><span class="check-label">Reviewer agent</span></div>
        <div class="check-node" data-check="6"><span class="check-label">SonarQube PR gate</span></div>
        <div class="check-node" data-check="7"><span class="check-label">Post-merge tests</span></div>
        <p class="check-hint" id="checkHint">Select a bad fix</p>
      </div>
    </div>
  </div>

  <div class="demo-section" id="demo3">
    <h3>Pull the plug</h3>
    <p>The crew saves a checkpoint to Postgres after every workflow step, before the next one starts. If the process is killed, a restart continues the same night from the last checkpoint. The step that was running runs again, so every step first checks whether its side effect already happened.</p>
    <div class="pull-plug-panel" id="pullPlugPanel">
      <div class="workflow-steps-wrapper">
        <div class="workflow-steps">
          <div class="workflow-step" data-step="prepare"><span class="step-name">prepare</span><span class="step-state">waiting</span></div>
          <div class="workflow-step" data-step="fix"><span class="step-name">fix</span><span class="step-state">waiting</span></div>
          <div class="workflow-step" data-step="verify"><span class="step-name">verify</span><span class="step-state">waiting</span></div>
          <div class="workflow-step" data-step="review"><span class="step-name">review</span><span class="step-state">waiting</span></div>
          <div class="workflow-step" data-step="open_pr"><span class="step-name">open_pr</span><span class="step-state">waiting</span></div>
          <div class="workflow-step" data-step="gate"><span class="step-name">gate</span><span class="step-state">waiting</span></div>
          <div class="workflow-step" data-step="merge"><span class="step-name">merge</span><span class="step-state">waiting</span></div>
        </div>
        <div class="killed-overlay" id="killedOverlay" hidden>
          <p id="killedMessage"></p>
        </div>
      </div>
      <div class="workflow-controls">
        <button class="btn btn-primary" id="runBtn" aria-label="Run workflow">Run</button>
        <button class="btn" id="killBtn" aria-label="Kill process" disabled>kill -9</button>
        <button class="btn" id="restartBtn" aria-label="Restart workflow" disabled>Restart</button>
        <button class="btn" id="resetBtn" aria-label="Reset workflow">Reset</button>
      </div>
      <div class="console-box" id="consoleBox" hidden></div>
    </div>
  </div>
</section>`;
}

export function explainerCss(): string {
  return `#how {
  padding: 48px 0;
}

#how h2 {
  font-size: 40px;
  font-weight: 600;
  letter-spacing: -0.02em;
  margin-bottom: 16px;
  color: var(--mist);
}

#how > p {
  font-size: 17px;
  line-height: 1.5;
  color: var(--mist);
  max-width: 800px;
  margin-bottom: 48px;
}

#how .demo-section {
  background-color: var(--graphite);
  border-radius: 12px;
  padding: 32px;
  margin-bottom: 32px;
}

#how h3 {
  font-size: 28px;
  font-weight: 600;
  letter-spacing: -0.02em;
  margin-bottom: 16px;
  color: var(--mist);
}

#how .demo-intro {
  font-size: 15px;
  color: var(--dusk);
  margin-bottom: 24px;
}

#how .btn {
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Segoe UI Variable", system-ui, sans-serif;
  font-size: 14px;
  font-weight: 500;
  padding: 8px 20px;
  border-radius: 100px;
  border: 1px solid var(--ghost);
  background: transparent;
  color: var(--ghost);
  cursor: pointer;
  transition: background-color 300ms, border-color 300ms, color 300ms, opacity 300ms;
}

#how .btn:hover:not(:disabled) {
  background-color: rgba(185, 167, 245, 0.1);
}

#how .btn:focus-visible {
  outline: 2px solid var(--ghost);
  outline-offset: 2px;
}

#how .btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

#how .btn-primary {
  background-color: var(--ghost);
  color: var(--black);
}

#how .btn-primary:hover:not(:disabled) {
  background-color: var(--mist);
}

/* Demo 1: Stage track */
#how .stage-track {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 24px;
  position: relative;
}

#how .stage-node {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  background: transparent;
  border: none;
  cursor: pointer;
  min-width: 80px;
  transition: opacity 300ms;
}

#how .stage-node:focus-visible {
  outline: 2px solid var(--ghost);
  outline-offset: 2px;
  border-radius: 4px;
}

#how .stage-line {
  position: absolute;
  top: 24px;
  left: 52px;
  right: 52px;
  height: 1px;
  background-color: rgba(238, 234, 248, 0.12);
  z-index: 0;
}

#how .packet-dot {
  position: absolute;
  top: 20px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background-color: rgba(238, 234, 248, 0.4);
  z-index: 1;
  transition: left 600ms ease-out;
}

#how .stage-dot {
  position: relative;
  z-index: 2;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background-color: var(--dusk);
  transition: background-color 300ms, transform 300ms;
}

#how .stage-node[aria-current="true"] .stage-dot {
  background-color: var(--ghost);
  transform: scale(1.3);
}

#how .stage-label {
  font-size: 12px;
  color: var(--dusk);
  transition: color 300ms;
}

#how .stage-node[aria-current="true"] .stage-label {
  color: var(--ghost);
}

@media (max-width: 760px) {
  #how .stage-track {
    flex-direction: column;
    align-items: flex-start;
  }

  #how .stage-node {
    flex-direction: row;
    min-width: auto;
  }
}

/* Demo 1: Detail panel */
#how .stage-detail-panel {
  min-height: 280px;
  margin-bottom: 24px;
}

#how .stage-detail h4 {
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.02em;
  margin-bottom: 12px;
  color: var(--mist);
}

#how .stage-detail p {
  font-size: 14px;
  line-height: 1.5;
  margin-bottom: 12px;
}

#how .stage-who {
  color: var(--dusk);
}

#how .stage-what-label,
#how .stage-why-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--dusk);
  margin-bottom: 4px;
}

#how .stage-what,
#how .stage-why {
  color: var(--mist);
  margin-bottom: 12px;
}

#how .stage-status {
  font-family: ui-monospace, "SF Mono", Menlo, monospace;
  font-size: 13px;
  color: var(--ghost);
  margin-top: 16px;
}

#how .diff-display {
  background-color: var(--black);
  border-radius: 8px;
  padding: 16px;
  font-family: ui-monospace, "SF Mono", Menlo, monospace;
  font-size: 13px;
  line-height: 1.6;
  overflow-x: auto;
  margin: 16px 0;
}

#how .diff-display code {
  white-space: pre;
}

#how .diff-line {
  display: block;
}

#how .diff-line.del {
  color: var(--rose);
}

#how .diff-line.add {
  color: var(--ghost);
}

#how .stage-controls {
  display: flex;
  gap: 12px;
  margin-bottom: 16px;
}

#how .pr-info {
  font-size: 13px;
  color: var(--dusk);
}

/* Demo 2: Bad fixes */
#how .bad-fix-layout {
  display: flex;
  gap: 32px;
}

#how .bad-fix-cards {
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex: 1;
}

#how .bad-fix-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 16px;
  background-color: var(--black);
  border: 1px solid transparent;
  border-radius: 8px;
  cursor: pointer;
  text-align: left;
  transition: border-color 300ms, background-color 300ms;
}

#how .bad-fix-card:hover {
  border-color: var(--dusk);
}

#how .bad-fix-card:focus-visible {
  outline: 2px solid var(--ghost);
  outline-offset: 2px;
}

#how .bad-fix-card.selected {
  border-color: var(--ghost);
  background-color: rgba(185, 167, 245, 0.05);
}

#how .card-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--mist);
}

#how .card-desc {
  font-size: 13px;
  color: var(--dusk);
}

#how .card-stopped {
  font-size: 12px;
  color: var(--ghost);
  margin-top: 4px;
  display: none;
}

#how .bad-fix-card.selected .card-stopped {
  display: block;
}

#how .check-chain {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 180px;
  position: relative;
}

#how .check-node {
  padding: 8px 12px;
  background-color: var(--black);
  border-radius: 6px;
  transition: background-color 300ms, opacity 300ms;
}

#how .check-label {
  font-size: 13px;
  color: var(--dusk);
  transition: color 300ms;
}

#how .check-node.passed {
  background-color: transparent;
}

#how .check-node.passed .check-label {
  color: var(--ghost);
}

#how .check-node.stopped {
  background-color: rgba(227, 154, 176, 0.15);
}

#how .check-node.stopped .check-label {
  color: var(--rose);
}

#how .check-node.stopped::after {
  content: " — Stopped here";
  color: var(--rose);
  font-size: 12px;
}

#how .check-node.dimmed {
  opacity: 0.4;
}

#how .check-hint {
  font-size: 13px;
  color: var(--dusk);
  margin-top: 8px;
}

@media (max-width: 760px) {
  #how .bad-fix-layout {
    flex-direction: column;
  }

  #how .check-chain {
    min-width: auto;
  }
}

/* Hidden elements should actually be hidden */
#how [hidden] {
  display: none !important;
}

/* Overlay should never intercept clicks */
#how .killed-overlay {
  pointer-events: none;
}

/* Demo 3: Pull the plug */
#how .pull-plug-panel {
  position: relative;
}

#how .workflow-steps-wrapper {
  position: relative;
  margin-bottom: 24px;
}

#how .workflow-steps-wrapper.dimmed {
  opacity: 0.6;
}

#how .workflow-steps {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

#how .workflow-step {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  background-color: var(--black);
  border-radius: 6px;
}

#how .step-name {
  font-size: 14px;
  font-family: ui-monospace, "SF Mono", Menlo, monospace;
  color: var(--mist);
}

#how .step-state {
  font-size: 13px;
  color: var(--dusk);
  opacity: 1;
  transition: color 300ms, opacity 300ms;
}

/* Waiting state: dusk at full opacity (readable) */
#how .workflow-step.waiting .step-state {
  color: var(--dusk);
  opacity: 1;
}

/* Running state: ghost */
#how .workflow-step.running .step-state {
  color: var(--ghost);
  opacity: 1;
}

/* Done state: mist with checkpoint note */
#how .workflow-step.done .step-state {
  color: var(--mist);
  opacity: 1;
}

#how .workflow-step.done .checkpoint-note {
  font-size: 11px;
  color: var(--dusk);
  margin-left: 8px;
}

/* Interrupted state: rose */
#how .workflow-step.interrupted .step-state {
  color: var(--rose);
  opacity: 1;
}

#how .workflow-controls {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 16px;
}

#how .console-box {
  background-color: var(--black);
  border-radius: 6px;
  padding: 16px;
  font-family: ui-monospace, "SF Mono", Menlo, monospace;
  font-size: 12px;
  line-height: 1.6;
  color: var(--mist);
  max-height: 160px;
  overflow-y: auto;
  margin-bottom: 16px;
}

#how .console-line {
  margin-bottom: 4px;
}

#how .killed-overlay {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: rgba(22, 21, 28, 0.85);
  border-radius: 12px;
}

#how .killed-overlay p {
  font-size: 16px;
  color: var(--rose);
  text-align: center;
  padding: 24px;
  opacity: 1;
}

/* Reduced motion */
@media (prefers-reduced-motion: reduce) {
  #how *,
  #how *::before,
  #how *::after {
    transition-duration: 0.01ms !important;
    animation-duration: 0.01ms !important;
  }
}
`;
}

export function explainerJs(): string {
  return `(function() {
  'use strict';

  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Demo 1: Stage track
  var currentStage = 1;
  var playInterval = null;
  var isPlaying = false;

  function showStage(stage) {
    stage = Math.max(1, Math.min(8, stage));
    currentStage = stage;

    var nodes = document.querySelectorAll('#demo1 .stage-node');
    nodes.forEach(function(node) {
      var s = parseInt(node.getAttribute('data-stage'), 10);
      node.setAttribute('aria-current', s === stage ? 'true' : 'false');
    });

    var details = document.querySelectorAll('#demo1 .stage-detail');
    details.forEach(function(detail) {
      var s = parseInt(detail.getAttribute('data-stage'), 10);
      detail.hidden = s !== stage;
    });

    // Move packet dot to active stage
    var packetDot = document.getElementById('packetDot');
    var activeNode = document.querySelector('#demo1 .stage-node[data-stage="' + stage + '"]');
    if (packetDot && activeNode) {
      var trackRect = document.querySelector('#demo1 .stage-track').getBoundingClientRect();
      var nodeRect = activeNode.getBoundingClientRect();
      var leftPos = nodeRect.left - trackRect.left + (nodeRect.width / 2) - 5;
      if (reducedMotion) {
        packetDot.style.transition = 'none';
      } else {
        packetDot.style.transition = 'left 600ms ease-out';
      }
      packetDot.style.left = leftPos + 'px';
    }

    document.getElementById('prevBtn').disabled = stage === 1;
    document.getElementById('nextBtn').disabled = stage === 8;
  }

  function startPlay() {
    if (isPlaying) return;
    isPlaying = true;
    document.getElementById('playBtn').textContent = 'Pause';
    document.getElementById('playBtn').setAttribute('aria-label', 'Pause auto-advance');

    var interval = reducedMotion ? 2800 : 2800;
    playInterval = setInterval(function() {
      if (currentStage < 8) {
        showStage(currentStage + 1);
      } else {
        stopPlay();
      }
    }, interval);
  }

  function stopPlay() {
    isPlaying = false;
    if (playInterval) {
      clearInterval(playInterval);
      playInterval = null;
    }
    document.getElementById('playBtn').textContent = 'Play';
    document.getElementById('playBtn').setAttribute('aria-label', 'Play auto-advance');
  }

  document.querySelectorAll('#demo1 .stage-node').forEach(function(node) {
    node.addEventListener('click', function() {
      stopPlay();
      showStage(parseInt(node.getAttribute('data-stage'), 10));
    });
  });

  document.getElementById('prevBtn').addEventListener('click', function() {
    stopPlay();
    showStage(currentStage - 1);
  });

  document.getElementById('nextBtn').addEventListener('click', function() {
    stopPlay();
    showStage(currentStage + 1);
  });

  document.getElementById('playBtn').addEventListener('click', function() {
    if (isPlaying) {
      stopPlay();
    } else {
      if (currentStage === 8) showStage(1);
      startPlay();
    }
  });

  showStage(1);

  // Demo 2: Bad fixes
  var badFixData = {
    1: { passed: [1], stopped: 2 },
    2: { passed: [1, 2], stopped: 3 },
    3: { passed: [1], stopped: 2, special: true },
    4: { passed: [1, 2], stopped: 3 },
    5: { passed: [1, 2, 3, 4], stopped: 5 }
  };

  var selectedFix = null;

  function resetChecks() {
    document.querySelectorAll('#demo2 .check-node').forEach(function(node) {
      node.classList.remove('passed', 'stopped', 'dimmed');
    });
    document.getElementById('checkHint').textContent = 'Select a bad fix';
  }

  function showFix(fix) {
    selectedFix = fix;
    var data = badFixData[fix];

    document.querySelectorAll('#demo2 .bad-fix-card').forEach(function(card) {
      card.classList.toggle('selected', parseInt(card.getAttribute('data-fix'), 10) === fix);
    });

    resetChecks();

    data.passed.forEach(function(check) {
      var node = document.querySelector('#demo2 .check-node[data-check="' + check + '"]');
      if (node) node.classList.add('passed');
    });

    var stoppedNode = document.querySelector('#demo2 .check-node[data-check="' + data.stopped + '"]');
    if (stoppedNode) stoppedNode.classList.add('stopped');

    for (var i = data.stopped + 1; i <= 7; i++) {
      var dimNode = document.querySelector('#demo2 .check-node[data-check="' + i + '"]');
      if (dimNode) dimNode.classList.add('dimmed');
    }

    document.getElementById('checkHint').textContent = '';
  }

  document.querySelectorAll('#demo2 .bad-fix-card').forEach(function(card) {
    card.addEventListener('click', function() {
      showFix(parseInt(card.getAttribute('data-fix'), 10));
    });
  });

  // Demo 3: Pull the plug
  var workflowSteps = ['prepare', 'fix', 'verify', 'review', 'open_pr', 'gate', 'merge'];
  var currentWorkflowStep = -1;
  var workflowInterval = null;
  var workflowRunning = false;
  var wasKilled = false;
  var checkpoints = [];

  var stepTitles = {
    prepare: 'prepare',
    fix: 'fix',
    verify: 'verify',
    review: 'review',
    open_pr: 'open_pr',
    gate: 'gate',
    merge: 'merge'
  };

  function getStepDisplayName(step) {
    return step;
  }

  function resetWorkflow() {
    currentWorkflowStep = -1;
    workflowRunning = false;
    wasKilled = false;
    checkpoints = [];

    workflowSteps.forEach(function(step) {
      var el = document.querySelector('#demo3 .workflow-step[data-step="' + step + '"]');
      if (el) {
        el.classList.remove('running', 'done', 'interrupted');
        el.classList.add('waiting');
        var stateEl = el.querySelector('.step-state');
        stateEl.textContent = 'waiting';
        // Remove checkpoint note if present
        var existingNote = el.querySelector('.checkpoint-note');
        if (existingNote) existingNote.remove();
      }
    });

    document.querySelector('#demo3 .workflow-steps-wrapper').classList.remove('dimmed');
    document.getElementById('killedOverlay').hidden = true;
    document.getElementById('consoleBox').hidden = true;
    document.getElementById('consoleBox').innerHTML = '';

    document.getElementById('runBtn').disabled = false;
    document.getElementById('killBtn').disabled = true;
    document.getElementById('restartBtn').disabled = true;
    document.getElementById('resetBtn').disabled = false;
  }

  function updateStep(step, state) {
    var el = document.querySelector('#demo3 .workflow-step[data-step="' + step + '"]');
    if (!el) return;

    el.classList.remove('waiting', 'running', 'done', 'interrupted');
    el.classList.add(state);
    var stateEl = el.querySelector('.step-state');
    stateEl.textContent = state === 'done' ? 'done' : state;
    
    // Add checkpoint note for done state
    if (state === 'done') {
      var existingNote = el.querySelector('.checkpoint-note');
      if (!existingNote) {
        var note = document.createElement('span');
        note.className = 'checkpoint-note';
        note.textContent = 'checkpoint saved';
        stateEl.appendChild(note);
      }
    }
  }

  function runWorkflow(fromStep) {
    if (workflowRunning) return;
    workflowRunning = true;

    document.getElementById('runBtn').disabled = true;
    document.getElementById('killBtn').disabled = false;
    document.getElementById('restartBtn').disabled = true;

    var startIdx = fromStep ? workflowSteps.indexOf(fromStep) : 0;

    function advance() {
      currentWorkflowStep++;

      if (currentWorkflowStep >= workflowSteps.length) {
        workflowRunning = false;
        document.getElementById('killBtn').disabled = true;
        document.getElementById('runBtn').disabled = true;
        return;
      }

      var step = workflowSteps[currentWorkflowStep];
      updateStep(step, 'running');

      setTimeout(function() {
        if (!workflowRunning && !wasKilled) return;
        if (wasKilled) return;

        updateStep(step, 'done');
        checkpoints.push(step);

        if (currentWorkflowStep < workflowSteps.length - 1) {
          advance();
        } else {
          workflowRunning = false;
          document.getElementById('killBtn').disabled = true;
          document.getElementById('runBtn').disabled = true;
        }
      }, 1200);
    }

    advance();
  }

  function killWorkflow() {
    if (!workflowRunning) return;
    workflowRunning = false;
    wasKilled = true;

    if (workflowInterval) {
      clearInterval(workflowInterval);
      workflowInterval = null;
    }

    var step = workflowSteps[currentWorkflowStep];
    updateStep(step, 'interrupted');

    document.querySelector('#demo3 .workflow-steps-wrapper').classList.add('dimmed');

    var lastCheckpoint = checkpoints.length > 0 ? checkpoints[checkpoints.length - 1] : 'none';
    document.getElementById('killedMessage').textContent = 'Process killed. Last checkpoint: after ' + getStepDisplayName(lastCheckpoint) + '.';
    document.getElementById('killedOverlay').hidden = false;

    document.getElementById('killBtn').disabled = true;
    document.getElementById('restartBtn').disabled = false;
  }

  function restartWorkflow() {
    var interruptedStep = workflowSteps[currentWorkflowStep];
    var lastCheckpoint = checkpoints.length > 0 ? checkpoints[checkpoints.length - 1] : null;

    document.getElementById('killedOverlay').hidden = true;
    document.querySelector('#demo3 .workflow-steps-wrapper').classList.remove('dimmed');
    document.getElementById('consoleBox').hidden = false;

    var consoleBox = document.getElementById('consoleBox');
    consoleBox.innerHTML = '';

    function addLine(text) {
      var line = document.createElement('div');
      line.className = 'console-line';
      line.textContent = text;
      consoleBox.appendChild(line);
    }

    var lines = [
      'Latest night is still running: continue it',
      'Found 1 item in progress with a checkpoint after ' + getStepDisplayName(lastCheckpoint || 'unknown'),
      'Resuming at ' + getStepDisplayName(interruptedStep)
    ];

    // Special handling for specific steps
    if (interruptedStep === 'open_pr' || workflowSteps.indexOf(interruptedStep) > workflowSteps.indexOf('open_pr')) {
      if (lastCheckpoint && workflowSteps.indexOf(lastCheckpoint) < workflowSteps.indexOf('open_pr')) {
        lines.push('Branch night/AaKE9WKbMiYttWTswFPi already pushed: reuse it');
        lines.push('PR #3 already open for this branch: reuse it, no duplicate');
      }
    }
    if (interruptedStep === 'merge' || workflowSteps.indexOf(interruptedStep) > workflowSteps.indexOf('merge')) {
      if (lastCheckpoint && workflowSteps.indexOf(lastCheckpoint) < workflowSteps.indexOf('merge')) {
        lines.push('PR #3 already merged: treat as success');
      }
    }

    var delay = reducedMotion ? 50 : 400;
    var i = 0;
    function showLines() {
      if (i < lines.length) {
        addLine(lines[i]);
        i++;
        setTimeout(showLines, delay);
      } else {
        // Continue workflow from after the last checkpoint
        wasKilled = false;
        workflowRunning = false;
        var resumeIdx = lastCheckpoint ? workflowSteps.indexOf(lastCheckpoint) + 1 : 0;
        currentWorkflowStep = resumeIdx - 1;
        
        document.getElementById('restartBtn').disabled = true;
        document.getElementById('killBtn').disabled = false;
        
        runWorkflow();
      }
    }
    showLines();
  }

  document.getElementById('runBtn').addEventListener('click', function() {
    runWorkflow();
  });

  document.getElementById('killBtn').addEventListener('click', function() {
    killWorkflow();
  });

  document.getElementById('restartBtn').addEventListener('click', function() {
    restartWorkflow();
  });

  document.getElementById('resetBtn').addEventListener('click', function() {
    if (workflowInterval) {
      clearInterval(workflowInterval);
      workflowInterval = null;
    }
    workflowRunning = false;
    resetWorkflow();
  });

  resetWorkflow();
})();
`;
}
