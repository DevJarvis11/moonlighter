import { explainerHtml, explainerCss, explainerJs } from "./explainer.js";

export function renderDashboardPage(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Moonlighter · Mission Control</title>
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
      font-size: 15px;
      font-weight: 400;
      background-color: var(--black);
      color: var(--mist);
      min-height: 100vh;
      padding: 24px 16px;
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

    /* Top bar */
    .top-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 24px;
      gap: 16px;
      flex-wrap: wrap;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .brand-icon {
      width: 16px;
      height: 16px;
      color: var(--ghost);
    }

    .brand-text {
      font-size: 17px;
      font-weight: 600;
      color: var(--ghost);
    }

    .brand-divider {
      width: 1px;
      height: 16px;
      background: rgba(238, 234, 248, 0.2);
    }

    .brand-subtitle {
      font-size: 15px;
      color: var(--dusk);
    }

    .connection-indicator {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 13px;
    }

    .connection-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
    }

    .connection-dot.live {
      background: var(--ghost);
    }

    .connection-dot.reconnecting {
      background: var(--dusk);
    }

    .connection-text {
      color: var(--ghost);
    }

    .connection-text.reconnecting {
      color: var(--dusk);
    }

    .last-update {
      color: var(--dusk);
      font-size: 13px;
    }

    /* Tabs */
    .tabs-container {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 24px;
      border-bottom: 1px solid rgba(238, 234, 248, 0.08);
    }

    .tabs {
      display: flex;
      gap: 0;
      role: tablist;
    }

    .tab {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 12px 16px;
      font-size: 15px;
      color: var(--dusk);
      background: transparent;
      border: none;
      border-bottom: 2px solid transparent;
      cursor: pointer;
      transition: color 0.15s, border-color 0.15s;
    }

    .tab svg {
      width: 16px;
      height: 16px;
    }

    .tab:hover {
      color: var(--mist);
    }

    .tab.active {
      color: var(--ghost);
      border-bottom-color: var(--ghost);
    }

    .tab:focus-visible {
      outline-offset: -2px;
    }

    .tab-panel {
      display: none;
    }

    .tab-panel.active {
      display: block;
    }

    /* Status headline */
    .hero-section {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 24px;
      margin-bottom: 32px;
    }

    .hero-left {
      flex: 1;
      min-width: 0;
    }

    .status-headline {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 8px;
    }

    .status-icon-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--ghost);
      flex-shrink: 0;
    }

    .status-icon-dot.pulse {
      animation: pulse 2.4s ease-in-out infinite;
    }

    .status-icon-dot.rose {
      background: var(--rose);
    }

    @keyframes pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.4; }
    }

    .headline {
      font-size: 56px;
      font-weight: 600;
      letter-spacing: -0.03em;
      line-height: 1.1;
    }

    .hero-subline {
      font-size: 15px;
      color: var(--dusk);
    }

    @media (max-width: 600px) {
      .headline {
        font-size: 40px;
      }
    }

    /* Control panel */
    .control-panel {
      background: var(--graphite);
      border-radius: 14px;
      padding: 20px;
      min-width: 280px;
      max-width: 320px;
    }

    .control-section-title {
      font-size: 13px;
      font-weight: 600;
      color: var(--dusk);
      margin-bottom: 12px;
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .control-inputs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 12px;
    }

    .input-group {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .input-group label {
      font-size: 13px;
      color: var(--dusk);
    }

    .input-group input {
      width: 100%;
      padding: 8px 12px;
      font-size: 15px;
      background: var(--black);
      border: 1px solid rgba(238, 234, 248, 0.2);
      border-radius: 8px;
      color: var(--mist);
      font-family: inherit;
    }

    .input-group input:focus {
      outline: 2px solid var(--ghost);
      outline-offset: 1px;
    }

    .control-buttons {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 10px 16px;
      font-size: 15px;
      font-weight: 500;
      border-radius: 8px;
      border: none;
      cursor: pointer;
      transition: opacity 0.15s;
    }

    .btn svg {
      width: 16px;
      height: 16px;
    }

    .btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .btn-primary {
      background: var(--ghost);
      color: var(--black);
    }

    .btn-secondary {
      background: transparent;
      border: 1px solid rgba(238, 234, 248, 0.3);
      color: var(--mist);
    }

    .btn-danger {
      background: transparent;
      border: 1px solid var(--rose);
      color: var(--rose);
    }

    .btn-note {
      font-size: 13px;
      color: var(--dusk);
      margin-top: 8px;
    }

    .control-status {
      margin-top: 12px;
      font-size: 13px;
    }

    .control-status.error {
      color: var(--rose);
    }

    .control-status.success {
      color: var(--ghost);
    }

    .stop-note {
      font-size: 13px;
      color: var(--dusk);
      margin-top: 4px;
    }

    /* Pipeline */
    .pipeline-section {
      margin-bottom: 32px;
    }

    .section-label {
      font-size: 13px;
      font-weight: 600;
      color: var(--dusk);
      margin-bottom: 12px;
    }

    .pipeline {
      display: flex;
      align-items: center;
      gap: 0;
      position: relative;
    }

    .pipeline-line {
      position: absolute;
      top: 14px;
      left: 12px;
      right: 12px;
      height: 2px;
      background: var(--dusk);
      opacity: 0.3;
    }

    .pipeline-stage {
      display: flex;
      flex-direction: column;
      align-items: center;
      flex: 1;
      position: relative;
      z-index: 1;
    }

    .stage-dot {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: var(--black);
      border: 2px solid var(--dusk);
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 8px;
      transition: border-color 0.3s, background 0.3s;
    }

    .stage-dot.active {
      border-color: var(--ghost);
      background: var(--ghost);
      animation: breathe 2.4s ease-in-out infinite;
    }

    .stage-dot.passed {
      border-color: var(--mist);
      background: var(--mist);
    }

    @keyframes breathe {
      0%, 100% { box-shadow: 0 0 0 0 rgba(185, 167, 245, 0.4); }
      50% { box-shadow: 0 0 0 6px rgba(185, 167, 245, 0.2); }
    }

    .stage-label {
      font-size: 11px;
      color: var(--dusk);
      text-align: center;
      transition: color 0.3s;
    }

    .stage-label.active {
      color: var(--ghost);
    }

    .stage-label.passed {
      color: var(--mist);
    }

    .packet-dot {
      position: absolute;
      top: 12px;
      width: 4px;
      height: 4px;
      border-radius: 50%;
      background: var(--ghost);
      opacity: 0;
      transition: transform 600ms ease-out, opacity 0.3s;
    }

    .packet-dot.visible {
      opacity: 1;
    }

    /* Vertical pipeline for mobile */
    @media (max-width: 760px) {
      .pipeline {
        flex-direction: column;
        align-items: flex-start;
        gap: 12px;
      }

      .pipeline-line {
        display: none;
      }

      .pipeline-stage {
        flex-direction: row;
        width: 100%;
        gap: 12px;
      }

      .stage-dot {
        margin-bottom: 0;
        flex-shrink: 0;
      }

      .stage-label {
        font-size: 13px;
        text-align: left;
      }
    }

    /* Numbers row */
    .numbers-row {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 24px;
      margin-bottom: 32px;
    }

    @media (max-width: 900px) {
      .numbers-row {
        grid-template-columns: repeat(2, 1fr);
      }
    }

    @media (max-width: 600px) {
      .numbers-row {
        grid-template-columns: 1fr;
      }
    }

    .number-card {
      padding: 16px;
      background: rgba(22, 21, 28, 0.4);
      border-radius: 12px;
    }

    .number-label {
      font-size: 13px;
      color: var(--dusk);
      margin-bottom: 8px;
    }

    .number-value {
      font-size: 32px;
      font-weight: 600;
      margin-bottom: 8px;
    }

    .number-bar {
      height: 4px;
      background: rgba(238, 234, 248, 0.1);
      border-radius: 2px;
      overflow: hidden;
      margin-bottom: 4px;
    }

    .number-bar-fill {
      height: 100%;
      background: var(--ghost);
      border-radius: 2px;
      transition: width 0.3s;
    }

    .number-caption {
      font-size: 13px;
      color: var(--dusk);
    }

    .heartbeat-note {
      font-size: 13px;
      color: var(--dusk);
      text-align: center;
      margin-top: 8px;
    }

    /* Two columns */
    .two-columns {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 32px;
      margin-bottom: 32px;
    }

    @media (max-width: 900px) {
      .two-columns {
        grid-template-columns: 1fr;
      }
    }

    .column {
      min-width: 0;
    }

    .card {
      background: rgba(22, 21, 28, 0.4);
      border-radius: 12px;
      padding: 16px;
    }

    .card-header {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 16px;
    }

    .card-header svg {
      width: 16px;
      height: 16px;
      color: var(--dusk);
    }

    .card-title {
      font-size: 15px;
      font-weight: 600;
    }

    /* Live feed */
    .live-feed {
      max-height: 400px;
      overflow-y: auto;
    }

    .feed-item {
      display: flex;
      gap: 12px;
      padding: 8px 0;
      border-bottom: 1px solid rgba(238, 234, 248, 0.05);
    }

    .feed-item:last-child {
      border-bottom: none;
    }

    .feed-time {
      font-size: 13px;
      color: var(--dusk);
      font-variant-numeric: tabular-nums;
      flex-shrink: 0;
      min-width: 70px;
    }

    .feed-text {
      font-size: 15px;
      word-break: break-word;
    }

    .feed-item.fade-in {
      animation: fadeIn 400ms ease-out;
    }

    @keyframes fadeIn {
      from { opacity: 0; transform: translateY(-4px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .empty-state {
      font-size: 13px;
      color: var(--dusk);
      padding: 12px 0;
    }

    /* Up next */
    .up-next-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .up-next-item {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 8px;
      background: rgba(0, 0, 0, 0.2);
      border-radius: 6px;
    }

    .up-next-file {
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
      font-size: 13px;
      color: var(--mist);
      word-break: break-all;
    }

    .up-next-meta {
      font-size: 12px;
      color: var(--dusk);
    }

    /* PR list */
    .pr-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-top: 16px;
    }

    .pr-item {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px;
      background: rgba(0, 0, 0, 0.2);
      border-radius: 6px;
    }

    .pr-link {
      font-size: 14px;
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
    }

    .pr-pill {
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 10px;
      font-weight: 500;
    }

    .pr-pill.merged {
      background: var(--ghost);
      color: var(--black);
    }

    .pr-pill.awaiting {
      background: transparent;
      border: 1px solid var(--mist);
      color: var(--mist);
    }

    .pr-pill.parked {
      background: var(--dusk);
      color: var(--black);
    }

    .pr-pill.failed {
      background: var(--rose);
      color: var(--black);
    }

    /* Source and proof row */
    .source-proof-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 32px;
      margin-bottom: 32px;
    }

    @media (max-width: 900px) {
      .source-proof-row {
        grid-template-columns: 1fr;
      }
    }

    .log-header {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-bottom: 12px;
    }

    .log-path {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    .log-path-text {
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
      font-size: 13px;
      word-break: break-all;
    }

    .copy-btn {
      font-size: 12px;
      padding: 4px 8px;
      background: transparent;
      border: 1px solid rgba(238, 234, 248, 0.2);
      border-radius: 4px;
      color: var(--ghost);
      cursor: pointer;
    }

    .copy-btn:hover {
      background: rgba(238, 234, 248, 0.1);
    }

    .log-meta {
      font-size: 12px;
      color: var(--dusk);
    }

    .hide-heartbeats {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 13px;
      margin-bottom: 12px;
    }

    .hide-heartbeats input {
      accent-color: var(--ghost);
    }

    .log-lines {
      background: rgba(0, 0, 0, 0.3);
      border-radius: 6px;
      padding: 12px;
      max-height: 300px;
      overflow-y: auto;
      font-size: 12px;
    }

    .log-line {
      margin-bottom: 4px;
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
    }

    .log-line-time {
      color: var(--dusk);
      margin-right: 8px;
    }

    .log-line-event {
      color: var(--ghost);
      margin-right: 8px;
    }

    .log-line-msg {
      color: var(--mist);
    }

    .log-line-data {
      color: var(--dusk);
      font-size: 11px;
      margin-left: 8px;
      word-break: break-all;
    }

    /* Proof */
    .proof-header {
      margin-bottom: 16px;
    }

    .proof-time {
      font-size: 13px;
      color: var(--dusk);
      margin-bottom: 4px;
    }

    .proof-span {
      font-size: 15px;
      margin-bottom: 8px;
    }

    .proof-gap {
      font-size: 13px;
      color: var(--dusk);
      margin-bottom: 12px;
    }

    .proof-progress {
      height: 4px;
      background: rgba(238, 234, 248, 0.1);
      border-radius: 2px;
      overflow: hidden;
      margin-bottom: 16px;
    }

    .proof-progress-fill {
      height: 100%;
      background: var(--ghost);
      border-radius: 2px;
    }

    .check-list {
      margin-bottom: 16px;
    }

    .check-item {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      padding: 8px 0;
      border-bottom: 1px solid rgba(238, 234, 248, 0.05);
    }

    .check-item:last-child {
      border-bottom: none;
    }

    .check-icon {
      width: 16px;
      height: 16px;
      flex-shrink: 0;
      margin-top: 2px;
    }

    .check-icon.passed {
      color: var(--ghost);
    }

    .check-icon.failed {
      color: var(--rose);
    }

    .check-content {
      flex: 1;
    }

    .check-name {
      font-size: 14px;
      font-weight: 500;
    }

    .check-reason {
      font-size: 13px;
      color: var(--dusk);
      margin-top: 2px;
    }

    .verify-box {
      background: rgba(0, 0, 0, 0.3);
      border-radius: 6px;
      padding: 12px;
    }

    .verify-command {
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
      font-size: 12px;
      word-break: break-all;
      margin-bottom: 8px;
    }

    .recheck-btn, .back-btn {
      font-size: 13px;
      padding: 6px 12px;
      background: transparent;
      border: 1px solid rgba(238, 234, 248, 0.2);
      border-radius: 6px;
      color: var(--ghost);
      cursor: pointer;
    }

    .recheck-btn:hover, .back-btn:hover {
      background: rgba(238, 234, 248, 0.1);
    }

    /* History */
    .totals-strip {
      display: flex;
      flex-wrap: wrap;
      gap: 24px;
      margin-bottom: 24px;
    }

    .total-item {
      font-size: 15px;
      color: var(--mist);
    }

    .total-item strong {
      font-weight: 600;
    }

    .merged-chart {
      background: rgba(22, 21, 28, 0.4);
      border-radius: 12px;
      margin-bottom: 24px;
      display: block;
    }

    .bar-chart {
      display: flex;
      align-items: flex-end;
      gap: 8px;
      height: 80px;
      padding: 16px;
      background: rgba(22, 21, 28, 0.4);
      border-radius: 12px;
      margin-bottom: 24px;
    }

    .bar-col {
      display: flex;
      flex-direction: column;
      align-items: center;
      flex: 1;
      min-width: 32px;
    }

    .bar-fill-col {
      width: 100%;
      max-width: 24px;
      background: var(--ghost);
      border-radius: 2px 2px 0 0;
    }

    .bar-label-col {
      font-size: 10px;
      color: var(--dusk);
      margin-top: 4px;
      text-align: center;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 48px;
    }

    .bar-value-col {
      font-size: 11px;
      color: var(--mist);
      margin-bottom: 4px;
    }

    .nights-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 24px;
    }

    .nights-table th {
      text-align: left;
      font-size: 13px;
      font-weight: 600;
      color: var(--dusk);
      padding: 8px;
      border-bottom: 1px solid rgba(238, 234, 248, 0.1);
    }

    .nights-table td {
      font-size: 14px;
      padding: 12px 8px;
      border-bottom: 1px solid rgba(238, 234, 248, 0.05);
    }

    .nights-table .mono {
      font-size: 13px;
    }

    .pr-all-table {
      width: 100%;
      border-collapse: collapse;
    }

    .pr-all-table th {
      text-align: left;
      font-size: 13px;
      font-weight: 600;
      color: var(--dusk);
      padding: 8px 12px;
      border-bottom: 1px solid rgba(238, 234, 248, 0.1);
    }

    .pr-all-table td {
      font-size: 14px;
      padding: 8px 12px;
      border-bottom: 1px solid rgba(238, 234, 248, 0.05);
    }

    .pr-all-table tbody tr:last-child td {
      border-bottom: none;
    }

    .pr-all-table .file {
      word-break: break-all;
    }

    @media (max-width: 600px) {
      .rule-col {
        display: none;
      }
    }

    /* Responsive hero section */
    @media (max-width: 760px) {
      .hero-section {
        flex-direction: column;
      }

      .control-panel {
        max-width: 100%;
        width: 100%;
      }
    }

    /* Prefers reduced motion */
    @media (prefers-reduced-motion: reduce) {
      .status-icon-dot.pulse,
      .stage-dot.active,
      .feed-item.fade-in {
        animation: none;
      }

      .packet-dot,
      .number-bar-fill,
      .tab,
      .stage-dot,
      .stage-label {
        transition: none;
      }
    }
  </style>
</head>
<body>
  <div class="container">
    <!-- Top bar -->
    <div class="top-bar">
      <div class="brand">
        <svg class="brand-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
        </svg>
        <span class="brand-text">Moonlighter</span>
        <div class="brand-divider"></div>
        <span class="brand-subtitle">Mission Control</span>
      </div>
      <div class="connection-indicator">
        <span class="connection-dot" id="connection-dot"></span>
        <span class="connection-text" id="connection-text">Live</span>
        <span class="last-update" id="last-update"></span>
      </div>
    </div>

    <!-- Tabs -->
    <div class="tabs-container">
      <div class="tabs" role="tablist" aria-label="Mission Control tabs">
        <button class="tab active" role="tab" aria-selected="true" aria-controls="live-panel" id="live-tab" data-tab="live">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
          </svg>
          Live
        </button>
        <button class="tab" role="tab" aria-selected="false" aria-controls="history-panel" id="history-tab" data-tab="history">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10"></circle>
            <polyline points="12 6 12 12 16 14"></polyline>
          </svg>
          History
        </button>
        <button class="tab" role="tab" aria-selected="false" aria-controls="how-panel" id="how-tab" data-tab="how">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path>
            <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>
          </svg>
          How it works
        </button>
      </div>
    </div>

    <!-- Live tab -->
    <div class="tab-panel active" id="live-panel" role="tabpanel" aria-labelledby="live-tab">
      <!-- Hero section -->
      <div class="hero-section">
        <div class="hero-left">
          <div class="status-headline">
            <span class="status-icon-dot" id="status-icon-dot"></span>
            <h1 class="headline" id="headline">Loading...</h1>
          </div>
          <div class="hero-subline" id="subline"></div>
        </div>
        <div class="control-panel" id="control-panel" style="display: none;">
          <!-- Control panel content rendered by JS -->
        </div>
      </div>

      <!-- Pipeline -->
      <div class="pipeline-section">
        <div class="section-label">Pipeline</div>
        <div class="pipeline" id="pipeline">
          <div class="pipeline-line"></div>
          <div class="packet-dot" id="packet-dot"></div>
          <div class="pipeline-stage" data-stage="0">
            <div class="stage-dot"></div>
            <div class="stage-label">Prepare</div>
          </div>
          <div class="pipeline-stage" data-stage="1">
            <div class="stage-dot"></div>
            <div class="stage-label">Fix</div>
          </div>
          <div class="pipeline-stage" data-stage="2">
            <div class="stage-dot"></div>
            <div class="stage-label">Verify</div>
          </div>
          <div class="pipeline-stage" data-stage="3">
            <div class="stage-dot"></div>
            <div class="stage-label">Review</div>
          </div>
          <div class="pipeline-stage" data-stage="4">
            <div class="stage-dot"></div>
            <div class="stage-label">Pull request</div>
          </div>
          <div class="pipeline-stage" data-stage="5">
            <div class="stage-dot"></div>
            <div class="stage-label">Quality gate</div>
          </div>
          <div class="pipeline-stage" data-stage="6">
            <div class="stage-dot"></div>
            <div class="stage-label">Merge</div>
          </div>
        </div>
      </div>

      <!-- Numbers row -->
      <div class="numbers-row" id="numbers-row">
        <!-- Rendered by JS -->
      </div>

      <div class="heartbeat-note" id="heartbeat-note" style="display: none;"></div>

      <!-- Two columns: Live feed + Up next -->
      <div class="two-columns">
        <div class="column">
          <div class="card">
            <div class="card-header">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
              </svg>
              <span class="card-title">Live feed</span>
            </div>
            <div class="live-feed" id="live-feed">
              <div class="empty-state">Loading...</div>
            </div>
          </div>
        </div>
        <div class="column">
          <div class="card">
            <div class="card-header">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="8" y1="6" x2="21" y2="6"></line>
                <line x1="8" y1="12" x2="21" y2="12"></line>
                <line x1="8" y1="18" x2="21" y2="18"></line>
                <line x1="3" y1="6" x2="3.01" y2="6"></line>
                <line x1="3" y1="12" x2="3.01" y2="12"></line>
                <line x1="3" y1="18" x2="3.01" y2="18"></line>
              </svg>
              <span class="card-title">Up next</span>
            </div>
            <div class="up-next-list" id="up-next">
              <div class="empty-state">Loading...</div>
            </div>
            <div class="pr-list" id="pr-list"></div>
          </div>
        </div>
      </div>

      <!-- Source and proof row -->
      <div class="source-proof-row">
        <div class="column">
          <div class="card">
            <div class="card-header">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                <polyline points="14 2 14 8 20 8"></polyline>
                <line x1="16" y1="13" x2="8" y2="13"></line>
                <line x1="16" y1="17" x2="8" y2="17"></line>
                <polyline points="10 9 9 9 8 9"></polyline>
              </svg>
              <span class="card-title">Run log</span>
            </div>
            <div id="log-content">
              <div class="empty-state">No log for this night yet.</div>
            </div>
          </div>
        </div>
        <div class="column">
          <div class="card">
            <div class="card-header">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
                <polyline points="9 12 11 14 15 10"></polyline>
              </svg>
              <span class="card-title">Proof</span>
            </div>
            <div id="proof-content">
              <div class="empty-state">No proof for this night yet.</div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- History tab -->
    <div class="tab-panel" id="history-panel" role="tabpanel" aria-labelledby="history-tab">
      <div id="history-content">
        <div class="empty-state">Loading history...</div>
      </div>
    </div>

    <!-- How it works tab -->
    <div class="tab-panel" id="how-panel" role="tabpanel" aria-labelledby="how-tab">
      ${explainerHtml()}
    </div>
  </div>
  <style id="explainer-css">
  ${explainerCss()}
  </style>

  <script id="main-script">
    // State
    let liveState = null;
    let control = null;
    let history = null;
    let reportNightIds = new Set();
    let reconnecting = false;
    let lastUpdateTime = null;
    let seenTimelineIds = new Set();
    let currentNightId = null;
    let viewingNightId = null;
    let hideHeartbeats = true;
    let es = null;
    let seenPrCount = 0;
    let historyTimer = null;
    let logTimer = null;
    let proofTimer = null;

    // Helpers
    function formatTime(d) {
      const date = new Date(d);
      return date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
    }

    function formatTimeShort(d) {
      const date = new Date(d);
      return date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
    }

    function formatDate(d) {
      const date = new Date(d);
      return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
    }

    function formatDuration(mins) {
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return h > 0 ? h + " h " + m + " min" : m + " min";
    }

    // Icons
    const icons = {
      moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>',
      activity: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>',
      clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>',
      book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path></svg>',
      play: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>',
      stop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect></svg>',
      zap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>',
      gauge: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a10 10 0 1 0 10 10H12V2z"></path><path d="M12 2a10 10 0 0 1 10 10"></path></svg>',
      coins: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6"></circle><circle cx="16" cy="16" r="6"></circle></svg>',
      timer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>',
      gitPr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="18" r="3"></circle><circle cx="6" cy="6" r="3"></circle><path d="M13 6h3v3"></path><path d="M18 15v-4a2 2 0 0 0-2-2H6"></path></svg>',
      list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line></svg>',
      fileText: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>',
      shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>',
      check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>',
      x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>',
      terminal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 17 10 11 4 5"></polyline><line x1="12" y1="19" x2="20" y2="19"></line></svg>',
      monitor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line></svg>',
    };

    // Render connection status
    function renderConnection() {
      const dot = document.getElementById("connection-dot");
      const text = document.getElementById("connection-text");
      const update = document.getElementById("last-update");

      dot.className = "connection-dot " + (reconnecting ? "reconnecting" : "live");
      text.className = "connection-text " + (reconnecting ? "reconnecting" : "");
      text.textContent = reconnecting ? "Reconnecting" : "Live";
      
      if (lastUpdateTime) {
        update.textContent = "updated " + formatTime(lastUpdateTime);
      }
    }

    // Render hero
    function renderHero() {
      const headline = document.getElementById("headline");
      const subline = document.getElementById("subline");
      const statusDot = document.getElementById("status-icon-dot");
      const panel = document.getElementById("control-panel");

      if (!liveState) {
        headline.textContent = "Loading...";
        subline.textContent = "";
        return;
      }

      const s = liveState;
      const ctrl = control;
      const state = ctrl?.state ?? "unknown";

      // Determine headline based on state
      if (state === "running") {
        if (s.now) {
          headline.textContent = s.now.step;
        } else {
          headline.textContent = "Between jobs";
        }
        statusDot.className = "status-icon-dot pulse";
      } else if (state === "stopping") {
        headline.textContent = "Stopping after this step";
        statusDot.className = "status-icon-dot";
      } else if (state === "interrupted") {
        headline.textContent = "Interrupted";
        statusDot.className = "status-icon-dot rose";
      } else {
        headline.textContent = "Off duty";
        statusDot.className = "status-icon-dot";
      }

      // Subline
      if (state === "running" || state === "stopping") {
        if (s.now) {
          subline.textContent = s.now.file + " · " + s.now.rule;
        } else {
          const started = formatTimeShort(s.night.startedAt);
          const elapsed = formatDuration(s.night.elapsedMin);
          subline.textContent = "Started " + started + ", " + elapsed + " of " + s.night.hours + " h";
        }
      } else if (state === "interrupted") {
        subline.textContent = "The last night did not finish. Resume continues it from its last checkpoint.";
      } else if (s.night.id) {
        const merged = s.counts.merged;
        const before = s.debt.before;
        const current = s.debt.current;
        const spend = s.spend.usd.toFixed(2);
        subline.textContent = "Last night: " + merged + " merged, debt " + before + " to " + current + " minutes, $" + spend;
      } else {
        subline.textContent = "No nights yet";
      }

      // Control panel
      if (!ctrl) {
        panel.style.display = "none";
        return;
      }

      panel.style.display = "block";
      renderControlPanel();
    }

    // Render control panel
    function renderControlPanel() {
      const panel = document.getElementById("control-panel");
      const ctrl = control;
      if (!ctrl) {
        panel.innerHTML = "";
        return;
      }

      const state = ctrl.state;
      const canStart = ctrl.canStart;
      const canStop = ctrl.canStop;
      const canPullPlug = ctrl.canPullPlug;
      const defaults = ctrl.defaults;
      const stopFile = ctrl.stopFilePresent;
      const source = ctrl.source;
      const pids = ctrl.pids;

      let html = "";

      // Source indicator
      if ((state === "running" || state === "stopping") && source) {
        const icon = source === "dashboard" ? icons.monitor : icons.terminal;
        const text = source === "dashboard" ? "Started from Mission Control" : "Started in a terminal";
        html += '<div class="control-section-title">' + icon + text + '</div>';
      }

      if (state === "idle" || state === "interrupted") {
        html += '<div class="control-section-title">Start a night</div>';
        html += '<div class="control-inputs">';
        html += '<div class="input-group"><label for="hours-input">Hours</label>';
        html += '<input type="number" id="hours-input" min="1" max="12" step="1" value="' + defaults.hours + '"></div>';
        html += '<div class="input-group"><label for="budget-input">Budget, USD</label>';
        html += '<input type="number" id="budget-input" min="0.5" max="20" step="0.5" value="' + defaults.budgetUsd + '"></div>';
        html += '</div>';
        html += '<div class="control-buttons">';
        html += '<button class="btn btn-primary" id="start-btn">' + icons.play + ctrl.startLabel + '</button>';
        html += '</div>';
        html += '<div class="btn-note">Runs pnpm crew run on this machine. Keep the laptop awake.</div>';
        if (stopFile) {
          html += '<div class="btn-note">A STOP file is present. Starting clears it.</div>';
        }
      } else if (state === "running") {
        html += '<div class="control-buttons">';
        html += '<button class="btn btn-secondary" id="stop-btn">' + icons.stop + 'Stop after this step</button>';
        html += '</div>';
        html += '<div class="stop-note">The crew finishes the current step, then stops.</div>';
        if (canPullPlug) {
          html += '<button class="btn btn-danger" id="pull-plug-btn">' + icons.zap + 'Pull the plug</button>';
          html += '<div class="stop-note">kill -9 on the crew process, for the crash test. Resume continues from the last checkpoint.</div>';
        }
      } else if (state === "stopping") {
        html += '<div class="control-buttons">';
        html += '<button class="btn btn-secondary" disabled>' + icons.stop + 'Stopping…</button>';
        html += '</div>';
      }

      html += '<div class="control-status" id="control-status" role="status" aria-live="polite"></div>';

      panel.innerHTML = html;

      // Attach event listeners
      const startBtn = document.getElementById("start-btn");
      const stopBtn = document.getElementById("stop-btn");
      const pullPlugBtn = document.getElementById("pull-plug-btn");

      if (startBtn) {
        startBtn.addEventListener("click", handleStart);
      }
      if (stopBtn) {
        stopBtn.addEventListener("click", handleStop);
      }
      if (pullPlugBtn) {
        pullPlugBtn.addEventListener("click", handlePullPlug);
      }
    }

    // Control actions
    async function handleStart() {
      const btn = document.getElementById("start-btn");
      const status = document.getElementById("control-status");
      const hours = document.getElementById("hours-input").value;
      const budget = document.getElementById("budget-input").value;

      btn.disabled = true;
      status.textContent = "";
      status.className = "control-status";

      try {
        const res = await fetch("/api/run/start", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-mission-control": "1"
          },
          body: JSON.stringify({ hours: parseInt(hours, 10), budgetUsd: parseFloat(budget) })
        });
        const data = await res.json();
        if (!res.ok) {
          status.textContent = data.error || "Failed to start";
          status.className = "control-status error";
        } else {
          status.textContent = "Started";
          status.className = "control-status success";
          await fetchControl();
        }
      } catch (e) {
        status.textContent = "Network error";
        status.className = "control-status error";
      } finally {
        btn.disabled = false;
      }
    }

    async function handleStop() {
      const btn = document.getElementById("stop-btn");
      const status = document.getElementById("control-status");

      btn.disabled = true;
      status.textContent = "";
      status.className = "control-status";

      try {
        const res = await fetch("/api/run/stop", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-mission-control": "1"
          }
        });
        const data = await res.json();
        if (!res.ok) {
          status.textContent = data.error || "Failed to stop";
          status.className = "control-status error";
        } else {
          status.textContent = "Stopping...";
          status.className = "control-status success";
          await fetchControl();
        }
      } catch (e) {
        status.textContent = "Network error";
        status.className = "control-status error";
      } finally {
        btn.disabled = false;
      }
    }

    async function handlePullPlug() {
      const confirmed = window.confirm("Kill the crew process now? It will resume from its last checkpoint when you press Resume night.");
      if (!confirmed) return;

      const btn = document.getElementById("pull-plug-btn");
      const status = document.getElementById("control-status");

      btn.disabled = true;
      status.textContent = "";
      status.className = "control-status";

      try {
        const res = await fetch("/api/run/kill", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-mission-control": "1"
          }
        });
        const data = await res.json();
        if (!res.ok) {
          status.textContent = data.error || "Failed";
          status.className = "control-status error";
        } else {
          status.textContent = "Killed PIDs: " + data.pids.join(", ");
          status.className = "control-status success";
          await fetchControl();
        }
      } catch (e) {
        status.textContent = "Network error";
        status.className = "control-status error";
      } finally {
        btn.disabled = false;
      }
    }

    async function fetchControl() {
      try {
        const res = await fetch("/api/control");
        if (res.ok) {
          control = await res.json();
          renderHero();
        }
      } catch (e) {
        // ignore
      }
    }

    // Render pipeline
    function renderPipeline() {
      const stages = document.querySelectorAll(".pipeline-stage");
      const packet = document.getElementById("packet-dot");
      const stepIndex = liveState?.now?.stepIndex ?? -1;

      stages.forEach((stage, i) => {
        const dot = stage.querySelector(".stage-dot");
        const label = stage.querySelector(".stage-label");

        if (i < stepIndex) {
          dot.className = "stage-dot passed";
          label.className = "stage-label passed";
        } else if (i === stepIndex) {
          dot.className = "stage-dot active";
          label.className = "stage-label active";
        } else {
          dot.className = "stage-dot";
          label.className = "stage-label";
        }
      });

      // Packet dot position
      if (stepIndex >= 0 && liveState?.night?.status === "running") {
        const activeStage = stages[stepIndex];
        if (activeStage) {
          const stageDot = activeStage.querySelector(".stage-dot");
          const rect = stageDot.getBoundingClientRect();
          const pipeline = document.getElementById("pipeline");
          const pipelineRect = pipeline.getBoundingClientRect();
          const offset = rect.left - pipelineRect.left + rect.width / 2 - 2;
          packet.style.transform = "translateX(" + offset + "px)";
          packet.classList.add("visible");
        }
      } else {
        packet.classList.remove("visible");
      }
    }

    // Render numbers
    function renderNumbers() {
      const row = document.getElementById("numbers-row");
      const s = liveState;

      if (!s) {
        row.innerHTML = "";
        return;
      }

      const debtPct = s.debt.before > 0 ? Math.max(0, Math.min(100, (s.debt.current / s.debt.before) * 100)) : 0;
      const spendPct = s.spend.budgetUsd > 0 ? Math.max(0, Math.min(100, (s.spend.usd / s.spend.budgetUsd) * 100)) : 0;
      const elapsedPct = s.night.hours > 0 ? Math.max(0, Math.min(100, (s.night.elapsedMin / (s.night.hours * 60)) * 100)) : 0;

      let html = "";

      // Debt
      html += '<div class="number-card">';
      html += '<div class="number-label">Debt</div>';
      html += '<div class="number-value tabular">' + s.debt.current + '</div>';
      html += '<div class="number-bar"><div class="number-bar-fill" style="width: ' + debtPct + '%;"></div></div>';
      if (s.debt.before > 0) {
        html += '<div class="number-caption">from ' + s.debt.before + '</div>';
      } else {
        html += '<div class="number-caption">Debt not measured yet</div>';
      }
      html += '</div>';

      // Spend
      html += '<div class="number-card">';
      html += '<div class="number-label">Spend</div>';
      html += '<div class="number-value tabular">$' + s.spend.usd.toFixed(2) + '</div>';
      if (s.spend.budgetUsd > 0) {
        html += '<div class="number-bar"><div class="number-bar-fill" style="width: ' + spendPct + '%;"></div></div>';
        html += '<div class="number-caption">of $' + s.spend.budgetUsd.toFixed(2) + '</div>';
      } else {
        html += '<div class="number-bar"><div class="number-bar-fill" style="width: 0;"></div></div>';
        html += '<div class="number-caption">$' + s.spend.usd.toFixed(2) + ' spent</div>';
      }
      html += '</div>';

      // Time
      html += '<div class="number-card">';
      html += '<div class="number-label">Time</div>';
      
      // When night is not running, show last night's duration from history
      const nightStatus = s.night?.status || "finished";
      const isRunning = nightStatus === "running" || nightStatus === "starting" || nightStatus === "stopping";
      
      if (!isRunning && history?.nights) {
        // Find the matching night in history
        const historyNight = history.nights.find(n => n.id === s.night.id);
        const durationMin = historyNight?.durationMin;
        
        if (durationMin != null) {
          const h = Math.floor(durationMin / 60);
          const m = durationMin % 60;
          const durationStr = h > 0 ? h + " h " + m + " min" : m + " min";
          const barPct = s.night.hours > 0 ? Math.min(100, (durationMin / (s.night.hours * 60)) * 100) : 0;
          html += '<div class="number-value tabular">' + durationStr + '</div>';
          html += '<div class="number-bar"><div class="number-bar-fill" style="width: ' + barPct + '%;"></div></div>';
          html += '<div class="number-caption">last night, of ' + s.night.hours + ' h</div>';
        } else {
          html += '<div class="number-value tabular">—</div>';
          html += '<div class="number-bar"><div class="number-bar-fill" style="width: 0;"></div></div>';
          html += '<div class="number-caption">no duration recorded</div>';
        }
      } else {
        // Show elapsed time while running
        const elapsedMin = s.night.elapsedMin || 0;
        const h = Math.floor(elapsedMin / 60);
        const m = Math.round(elapsedMin % 60);
        const elapsedStr = h > 0 ? h + " h " + m + " min" : m + " min";
        const elapsedPct = s.night.hours > 0 ? Math.min(100, (elapsedMin / (s.night.hours * 60)) * 100) : 0;
        html += '<div class="number-value tabular">' + elapsedStr + '</div>';
        html += '<div class="number-bar"><div class="number-bar-fill" style="width: ' + elapsedPct + '%;"></div></div>';
        html += '<div class="number-caption">of ' + s.night.hours + ' h</div>';
      }
      html += '</div>';

      // Outcomes
      html += '<div class="number-card">';
      html += '<div class="number-label">Outcomes</div>';
      html += '<div class="number-value tabular" style="font-size: 18px;">';
      html += s.counts.merged + ' merged · ' + s.counts.awaitingApproval + ' awaiting approval · ' + s.counts.parked + ' parked · ' + s.counts.failed + ' failed · ' + s.counts.queued + ' queued';
      html += '</div>';
      html += '</div>';

      row.innerHTML = html;

      // Heartbeat note
      const note = document.getElementById("heartbeat-note");
      if (control?.state === "running" && s.night.lastHeartbeatAt) {
        const minAgo = Math.round((Date.now() - new Date(s.night.lastHeartbeatAt).getTime()) / 60000);
        note.textContent = "Last heartbeat " + minAgo + " min ago";
        note.style.display = "block";
      } else {
        note.style.display = "none";
      }
    }

    // Render live feed
    function renderLiveFeed() {
      const feed = document.getElementById("live-feed");
      if (!liveState || !liveState.timeline) {
        feed.innerHTML = '<div class="empty-state">No events yet.</div>';
        return;
      }

      const items = liveState.timeline.slice(0, 40);
      let html = "";
      for (const item of items) {
        const timeStr = formatTime(item.at);
        const id = timeStr + "-" + item.text;
        const isNew = !seenTimelineIds.has(id);
        seenTimelineIds.add(id);
        html += '<div class="feed-item' + (isNew ? " fade-in" : "") + '">';
        html += '<div class="feed-time tabular">' + timeStr + '</div>';
        html += '<div class="feed-text">' + escapeHtml(item.text) + '</div>';
        html += '</div>';
      }

      if (items.length === 0) {
        feed.innerHTML = '<div class="empty-state">No events yet.</div>';
      } else {
        feed.innerHTML = html;
      }
    }

    function escapeHtml(str) {
      const div = document.createElement("div");
      div.textContent = str;
      return div.innerHTML;
    }

    // Render up next
    function renderUpNext() {
      const el = document.getElementById("up-next");
      const prEl = document.getElementById("pr-list");

      if (!history || !history.queued) {
        el.innerHTML = '<div class="empty-state">Loading...</div>';
        prEl.innerHTML = "";
        return;
      }

      // Queue
      const queued = history.queued.slice(0, 6);
      let html = "";
      if (queued.length === 0) {
        html = '<div class="empty-state">The queue is empty. The scout refills it when a night starts.</div>';
      } else {
        for (const item of queued) {
          html += '<div class="up-next-item">';
          html += '<div class="up-next-file">' + escapeHtml(item.file) + '</div>';
          html += '<div class="up-next-meta">' + escapeHtml(item.rule) + ' · ' + item.effortMin + ' min</div>';
          html += '</div>';
        }
      }
      el.innerHTML = html;

      // PRs
      if (!liveState || !liveState.prs) {
        prEl.innerHTML = "";
        return;
      }

      html = "";
      html += '<div class="card-header" style="margin-top: 16px;">';
      html += icons.gitPr + '<span class="card-title">Pull requests</span>';
      html += '</div>';

      if (liveState.prs.length === 0) {
        html += '<div class="empty-state">No pull requests yet.</div>';
      } else {
        html += '<div style="display: flex; flex-direction: column; gap: 8px;">';
        for (const pr of liveState.prs) {
          let pillClass = "parked";
          if (pr.status === "merged") pillClass = "merged";
          else if (pr.status === "parked" && pr.status.includes("awaiting approval")) pillClass = "awaiting";
          else if (pr.status === "failed") pillClass = "failed";

          html += '<div class="pr-item">';
          html += '<a href="' + pr.url + '" target="_blank" rel="noopener" class="pr-link">#' + pr.number + '</a>';
          html += '<span class="pr-pill ' + pillClass + '">' + escapeHtml(pr.status) + '</span>';
          html += '</div>';
        }
        html += '</div>';
      }
      prEl.innerHTML = html;
    }

    // Render log
    async function renderLog() {
      const el = document.getElementById("log-content");
      const nightId = viewingNightId || currentNightId;
      if (!nightId) {
        el.innerHTML = '<div class="empty-state">No log for this night yet.</div>';
        return;
      }

      try {
        const res = await fetch("/api/log?night=" + encodeURIComponent(nightId) + "&limit=60");
        if (!res.ok) {
          el.innerHTML = '<div class="empty-state">No log for this night yet.</div>';
          return;
        }
        const data = await res.json();

        let html = "";
        html += '<div class="log-header">';
        html += '<div class="log-path">';
        html += '<span class="log-path-text">' + escapeHtml(data.path) + '</span>';
        html += '<button class="copy-btn" data-action="copy" data-copy="' + escapeHtml(data.path) + '">Copy path</button>';
        html += '</div>';
        html += '<div class="log-meta">' + data.sizeBytes + ' bytes · ' + data.lineCount + ' lines</div>';
        html += '</div>';
        
        html += '<div class="hide-heartbeats">';
        html += '<input type="checkbox" id="hide-heartbeats" ' + (hideHeartbeats ? "checked" : "") + '>';
        html += '<label for="hide-heartbeats">Hide heartbeats</label>';
        html += '</div>';

        html += '<div class="log-lines">';
        for (const line of data.lines) {
          if (hideHeartbeats && line.event === "heartbeat") continue;
          const time = line.time ? formatTime(line.time) : "";
          const event = line.event || "";
          const msg = line.msg || "";
          let dataStr = "";
          if (line.data) {
            try {
              dataStr = JSON.stringify(line.data).slice(0, 120);
            } catch {
              dataStr = "";
            }
          }
          html += '<div class="log-line">';
          if (time) html += '<span class="log-line-time tabular">' + time + '</span>';
          if (event) html += '<span class="log-line-event">' + escapeHtml(event) + '</span>';
          if (msg) html += '<span class="log-line-msg">' + escapeHtml(msg) + '</span>';
          if (dataStr) html += '<span class="log-line-data">' + escapeHtml(dataStr) + '</span>';
          html += '</div>';
        }
        html += '</div>';

        if (viewingNightId) {
          html += ' <button class="back-btn" data-action="back">Back to current</button>';
        }

        el.innerHTML = html;

        // Checkbox listener
        const checkbox = document.getElementById("hide-heartbeats");
        if (checkbox) {
          checkbox.addEventListener("change", function() {
            hideHeartbeats = this.checked;
            renderLog();
          });
        }
      } catch (e) {
        el.innerHTML = '<div class="empty-state">Failed to load log.</div>';
      }
    }

    // Render proof
    async function renderProof() {
      const el = document.getElementById("proof-content");
      const nightId = viewingNightId || currentNightId;
      if (!nightId) {
        el.innerHTML = '<div class="empty-state">No proof for this night yet.</div>';
        return;
      }

      try {
        const res = await fetch("/api/proof?night=" + encodeURIComponent(nightId));
        if (!res.ok) {
          el.innerHTML = '<div class="empty-state">No proof for this night yet.</div>';
          return;
        }
        const data = await res.json();

        let html = "";
        html += '<div class="proof-header">';
        if (data.first && data.last) {
          html += '<div class="proof-time">First: ' + data.first + ' · Last: ' + data.last + '</div>';
        }
        if (data.span) {
          html += '<div class="proof-span">' + data.span.hours + ' h ' + data.span.minutes + ' min</div>';
        }
        if (data.largestGap) {
          html += '<div class="proof-gap">Largest gap: ' + data.largestGap.gapMin + ' min</div>';
        }
        if (data.span) {
          const pct = Math.min(100, (data.span.hours / 6) * 100);
          html += '<div class="proof-progress"><div class="proof-progress-fill" style="width: ' + pct + '%;"></div></div>';
        }
        html += '</div>';

        if (data.checks && data.checks.length > 0) {
          html += '<div class="check-list">';
          for (const check of data.checks) {
            if (check.skipped) continue;
            const icon = check.passed ? icons.check : icons.x;
            const iconClass = check.passed ? "check-icon passed" : "check-icon failed";
            html += '<div class="check-item">';
            html += '<span class="' + iconClass + '">' + icon + '</span>';
            html += '<div class="check-content">';
            html += '<div class="check-name">' + escapeHtml(check.name) + '</div>';
            if (check.reason) {
              html += '<div class="check-reason">' + escapeHtml(check.reason) + '</div>';
            }
            html += '</div>';
            html += '</div>';
          }
          html += '</div>';
        }

        if (data.command) {
          html += '<div class="verify-box">';
          html += '<div class="verify-command">' + escapeHtml(data.command) + '</div>';
          html += '<button class="copy-btn" data-action="copy" data-copy="' + escapeHtml(data.command) + '">Copy</button>';
          html += '</div>';
        }

        html += '<button class="recheck-btn" data-action="recheck">Re-check</button>';

        if (viewingNightId) {
          html += ' <button class="back-btn" data-action="back">Back to current</button>';
        }

        el.innerHTML = html;
      } catch (e) {
        el.innerHTML = '<div class="empty-state">Failed to load proof.</div>';
      }
    }

    window.renderProof = renderProof;
    window.renderLog = renderLog;

    function backToCurrent() {
      viewingNightId = null;
      renderLog();
      renderProof();
    }
    window.backToCurrent = backToCurrent;

    // Render history
    async function renderHistory() {
      const el = document.getElementById("history-content");

      if (!history) {
        el.innerHTML = '<div class="empty-state">Loading history...</div>';
        return;
      }

      const totals = history.totals;
      const nights = history.nights;
      const prs = history.prs;

      let html = "";

      // Totals strip
      html += '<div class="totals-strip">';
      html += '<div class="total-item"><strong>' + totals.nights + '</strong> nights</div>';
      html += '<div class="total-item"><strong>' + totals.merged + '</strong> merged</div>';
      html += '<div class="total-item"><strong>' + totals.awaitingApproval + '</strong> awaiting approval</div>';
      html += '<div class="total-item"><strong>' + totals.debtReducedMin + '</strong> minutes of debt removed</div>';
      html += '<div class="total-item"><strong>$' + totals.costUsd.toFixed(2) + '</strong> model spend (Tirion\\'s estimate)</div>';
      html += '</div>';

      // Bar chart: Merged per night (SVG)
      if (nights.length > 0) {
        const maxMerged = Math.max(...nights.map(n => n.merged), 1);
        const reversedNights = nights.slice().reverse();
        const barWidth = 32;
        const gap = 8;
        const chartHeight = 120;
        const labelHeight = 20;
        const valueHeight = 18;
        const svgWidth = reversedNights.length * (barWidth + gap);
        const svgHeight = chartHeight + labelHeight + valueHeight;
        
        html += '<div class="section-label">Merged per night</div>';
        html += '<svg width="' + svgWidth + '" height="' + svgHeight + '" viewBox="0 0 ' + svgWidth + ' ' + svgHeight + '" class="merged-chart" role="img" aria-label="Merged PRs per night">';
        
        for (let i = 0; i < reversedNights.length; i++) {
          const night = reversedNights[i];
          const barHeight = night.merged > 0 ? Math.max(2, (night.merged / maxMerged) * chartHeight) : 2;
          const x = i * (barWidth + gap);
          const y = valueHeight + chartHeight - barHeight;
          
          // Value label above bar
          html += '<text x="' + (x + barWidth / 2) + '" y="' + (valueHeight - 4) + '" text-anchor="middle" fill="#EEEAF8" font-size="11" class="tabular">' + night.merged + '</text>';
          
          // Bar (ghost fill, 2px dusk baseline for 0 merged)
          if (night.merged === 0) {
            html += '<rect x="' + x + '" y="' + y + '" width="' + barWidth + '" height="2" fill="#8C87A0" rx="2"/>';
          } else {
            html += '<rect x="' + x + '" y="' + y + '" width="' + barWidth + '" height="' + barHeight + '" fill="#B9A7F5" rx="2"/>';
          }
          
          // Night id label below bar
          html += '<text x="' + (x + barWidth / 2) + '" y="' + (svgHeight - 4) + '" text-anchor="middle" fill="#8C87A0" font-size="10">' + night.id.slice(-4) + '</text>';
        }
        
        html += '</svg>';
      }

      // Nights table
      html += '<div class="section-label">Nights</div>';
      html += '<div style="overflow-x: auto;">';
      html += '<table class="nights-table">';
      html += '<thead><tr>';
      html += '<th>Night</th><th>Started</th><th>Duration</th><th>Merged</th><th>Parked</th><th>Failed</th><th>Debt</th><th>Spend</th><th>Stopped by</th><th>Links</th>';
      html += '</tr></thead><tbody>';
      for (const night of nights) {
        html += '<tr>';
        html += '<td class="mono">' + night.id + '</td>';
        html += '<td>' + formatDate(night.startedAt) + ' ' + formatTimeShort(night.startedAt) + '</td>';
        html += '<td class="tabular">' + (night.durationMin != null ? formatDuration(night.durationMin) : "—") + '</td>';
        html += '<td class="tabular">' + night.merged + '</td>';
        html += '<td class="tabular">' + night.parked + '</td>';
        html += '<td class="tabular">' + night.failed + '</td>';
        html += '<td class="tabular">';
        if (night.debtBefore != null && night.debtAfter != null) {
          html += night.debtBefore + ' → ' + night.debtAfter;
        } else {
          html += "—";
        }
        html += '</td>';
        html += '<td class="tabular">' + (night.costUsd != null ? "$" + night.costUsd.toFixed(2) : "—") + '</td>';
        html += '<td>' + (night.stoppedBy || "—") + '</td>';
        html += '<td>';
        if (reportNightIds.has(night.id)) {
          html += '<a href="/reports/' + escapeHtml(night.id) + '.html" target="_blank">Report</a> ';
        }
        html += '<a href="#" data-action="show-log" data-night="' + escapeHtml(night.id) + '">Log</a> ';
        html += '<a href="#" data-action="show-proof" data-night="' + escapeHtml(night.id) + '">Proof</a>';
        html += '</td>';
        html += '</tr>';
      }
      html += '</tbody></table>';
      html += '</div>';

      // All PRs table
      if (prs.length > 0) {
        html += '<div class="section-label" style="margin-top: 24px;">All pull requests</div>';
        html += '<div style="overflow-x: auto;">';
        html += '<table class="pr-all-table">';
        html += '<thead><tr>';
        html += '<th>PR</th><th>File</th><th class="rule-col">Rule</th><th>Status</th><th>Night</th>';
        html += '</tr></thead><tbody>';
        for (const pr of prs) {
          let pillClass = "";
          if (pr.status === "merged") pillClass = "merged";
          else if (pr.awaitingApproval) pillClass = "awaiting";
          else if (pr.status === "parked") pillClass = "parked";
          else if (pr.status === "failed") pillClass = "failed";
          
          html += '<tr>';
          html += '<td><a href="' + pr.url + '" target="_blank" rel="noopener">#' + pr.number + '</a></td>';
          html += '<td class="file">' + escapeHtml(pr.file) + '</td>';
          html += '<td class="rule-col">' + escapeHtml(pr.rule) + '</td>';
          html += '<td><span class="pr-pill ' + pillClass + '">' + escapeHtml(pr.status) + '</span></td>';
          html += '<td class="mono">' + pr.nightId + '</td>';
          html += '</tr>';
        }
        html += '</tbody></table>';
        html += '</div>';
      }

      el.innerHTML = html;
    }

    window.showNightLog = function(id) {
      viewingNightId = id;
      document.getElementById("live-tab").click();
      renderLog();
    };

    window.showNightProof = function(id) {
      viewingNightId = id;
      document.getElementById("live-tab").click();
      renderProof();
    };

    // Delegated click handler for data-action links
    function setupDelegatedClicks() {
      document.addEventListener("click", (e) => {
        const target = e.target;
        const el = target.closest("[data-action]");
        if (!el) return;

        const action = el.dataset.action;
        if (action === "show-log") {
          e.preventDefault();
          showNightLog(el.dataset.night);
        } else if (action === "show-proof") {
          e.preventDefault();
          showProof(el.dataset.night);
        }
      });
    }

    // Tab switching
    function setupTabs() {
      const tabs = document.querySelectorAll(".tab");
      const panels = document.querySelectorAll(".tab-panel");

      function activateTab(hash) {
        const tabId = hash.replace("#", "") || "live";
        tabs.forEach(tab => {
          const isActive = tab.dataset.tab === tabId;
          tab.classList.toggle("active", isActive);
          tab.setAttribute("aria-selected", isActive);
        });
        panels.forEach(panel => {
          const isActive = panel.id === tabId + "-panel";
          panel.classList.toggle("active", isActive);
        });

        // Fetch history when history tab is shown
        if (tabId === "history" && !history) {
          fetchHistory();
        }
      }

      // Handle click
      tabs.forEach(tab => {
        tab.addEventListener("click", () => {
          const hash = "#" + tab.dataset.tab;
          history.replaceState(null, "", hash);
          activateTab(hash);
        });
      });

      // Keyboard navigation
      const tablist = document.querySelector("[role=tablist]");
      tablist.addEventListener("keydown", e => {
        const currentTab = document.activeElement;
        if (!currentTab.classList.contains("tab")) return;

        const tabsArray = Array.from(tabs);
        const currentIndex = tabsArray.indexOf(currentTab);
        let newIndex;

        if (e.key === "ArrowRight") {
          newIndex = (currentIndex + 1) % tabsArray.length;
        } else if (e.key === "ArrowLeft") {
          newIndex = (currentIndex - 1 + tabsArray.length) % tabsArray.length;
        } else {
          return;
        }

        tabsArray[newIndex].focus();
        tabsArray[newIndex].click();
      });

      // Handle initial hash
      activateTab(window.location.hash || "#live");

      // Handle hashchange
      window.addEventListener("hashchange", () => {
        activateTab(window.location.hash || "#live");
      });
    }

    // Fetch history
    async function fetchHistory() {
      try {
        const res = await fetch("/api/history");
        const reportsRes = fetch("/api/reports");
        if (res.ok) {
          history = await res.json();
          const repRes = await reportsRes;
          if (repRes.ok) {
            const reports = await repRes.json();
            reportNightIds = new Set(reports.map(r => r.nightId));
          }
          renderHistory();
          renderUpNext();
        }
      } catch (e) {
        // ignore
      }
    }

    // SSE connection
    function connectSSE() {
      es = new EventSource("/api/stream");

      es.onmessage = e => {
        reconnecting = false;
        lastUpdateTime = new Date();
        renderConnection();

        try {
          const data = JSON.parse(e.data);
          liveState = data.live;
          control = data.control;

          const newNightId = liveState?.night?.id;
          const newMerged = liveState?.counts?.merged;
          const oldNightId = currentNightId;
          const oldMerged = seenPrCount;

          // Update currentNightId when it changes
          if (newNightId !== currentNightId) {
            currentNightId = newNightId;
            seenTimelineIds.clear();
            if (!viewingNightId) {
              renderLog();
              renderProof();
            }
          }

          // Refresh history when merged count changes
          if (newMerged !== oldMerged || newNightId !== oldNightId) {
            fetchHistory();
            seenPrCount = newMerged;
          }

          renderHero();
          renderPipeline();
          renderNumbers();
          renderLiveFeed();
          renderUpNext();
        } catch (err) {
          console.error("Failed to parse state:", err);
        }
      };

      es.onerror = () => {
        reconnecting = true;
        renderConnection();
      };
    }

    // Periodic refresh
    function startTimers() {
      // History refresh (30s)
      historyTimer = setInterval(() => {
        const hash = window.location.hash || "#live";
        if (hash === "#history") {
          fetchHistory();
        }
      }, 30000);

      // Log refresh (5s) when live tab is visible
      logTimer = setInterval(() => {
        const hash = window.location.hash || "#live";
        if (hash === "#live" && currentNightId && !viewingNightId) {
          renderLog();
        }
      }, 5000);

      // Proof refresh (60s)
      proofTimer = setInterval(() => {
        const hash = window.location.hash || "#live";
        if (hash === "#live" && currentNightId && !viewingNightId) {
          renderProof();
        }
      }, 60000);
    }

    // Init
    function init() {
      setupTabs();
      connectSSE();
      startTimers();
      renderConnection();
      setupDelegatedClicks();
    }

    init();
  </script>
  <script>${explainerJs()}</script>
</body>
</html>`;
}
