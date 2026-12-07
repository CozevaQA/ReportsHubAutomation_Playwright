import * as fs from 'fs';
import * as path from 'path';

import { AIReport } from '../ai/gemini-report';

// ============================================================
// This module builds the "Reports Hub" style HTML report using
// the SAME data your Excel generator already computes:
//   - extractStepData(data)      -> current run steps
//   - extractStepData(previousData) -> previous run steps
//   - aiReport (Gemini)          -> overallInsight / stepInsights / etc.
//
// Nothing here is mocked. Every value in the page is either a
// real field from results.json or real Gemini output.
// ============================================================

// ------------------------------------------------------------
// Types (kept local so this file can be dropped next to your
// existing report script without a circular import; if you'd
// rather share types, move these into your main file and import
// StepData / formatDuration / extractStepData from there instead
// of redefining them below).
// ------------------------------------------------------------

interface StepData {
  testCase: string;
  step: string;
  status: string; // 'Passed' | 'Failed' | 'Not Executed' | 'Skipped'
  duration: number | string;
  failureDetails: string;
}

type Trend = 'none' | 'recovered' | 'newfail' | 'persist-same' | 'persist-diff' | 'blocked';

function getFailureSignature(failureDetails: string): string {
  return failureDetails
    .split(/\nLocation:\s*/i, 1)[0]
    .replace(/\s+/g, ' ')
    .trim();
}

interface HtmlRow {
  testCase: string;
  step: string;
  status: string;
  duration: string;
  screenshots: string[];
  failureDetails: string;
  previousFailureDetails: string;
  previousAiInsight: string;
  previousStatus: string;
  trend: Trend;
  aiInsight: string;
  isFlaky: boolean;
  flakyReason: string;
}

// ------------------------------------------------------------
// Small helpers
// ------------------------------------------------------------

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function statusKey(status: string): 'passed' | 'failed' | 'notexec' | 'skipped' {
  const normalized = status.toLowerCase();
  if (normalized === 'passed') return 'passed';
  if (normalized === 'failed') return 'failed';
  if (normalized === 'not executed') return 'notexec';
  return 'skipped';
}

function formatDuration(duration: number | string | undefined): string {
  if (duration === undefined || duration === null || duration === '') return '—';
  const ms = typeof duration === 'number' ? duration : Number(duration);
  if (Number.isNaN(ms) || ms <= 0) return '—';
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatTotalDuration(duration: number | string | undefined): string {
  if (duration === undefined || duration === null || duration === '') {
    return '';
  }

  const milliseconds = typeof duration === 'number' ? duration : Number(duration);
  if (Number.isNaN(milliseconds) || milliseconds <= 0) {
    return '';
  }

  return `${(milliseconds / 60000).toFixed(1)} min`;
}

function getAiSection(
  insight: string,
  section: string,
  nextSections: string[]
): string {
  const nextSectionPattern = nextSections.join('|');
  const sectionPattern = new RegExp(
    `${section}:\\s*([\\s\\S]*?)(?=\\n(?:${nextSectionPattern}):|$)`,
    'i'
  );

  return insight.match(sectionPattern)?.[1]?.trim() || '';
}

function getFallbackFailureReason(text: string): string {
  return (text || '').split(/\r?\n/)[0].trim();
}

function sanitizeFileName(value: string): string {
  return value.replace(/[^a-z0-9._-]+/gi, '_').replace(/^_+|_+$/g, '');
}

function getComparedDateFolder(reportPath: string): string | null {
  let currentPath = path.dirname(reportPath);

  while (currentPath !== path.dirname(currentPath)) {
    const folderName = path.basename(currentPath);
    if (/^\d{4}-\d{2}-\d{2}$/.test(folderName)) {
      return folderName;
    }

    currentPath = path.dirname(currentPath);
  }

  return null;
}

function getScreenshotLinks(step: string, screenshotFolder: string): string[] {
  if (!fs.existsSync(screenshotFolder)) {
    return [];
  }

  const stepPrefix = `${sanitizeFileName(step).toLowerCase()}--`;

  return fs
    .readdirSync(screenshotFolder)
    .filter((fileName) =>
      fileName.toLowerCase().endsWith('.png') &&
      fileName.toLowerCase().startsWith(stepPrefix),
    )
    .sort()
    .map((fileName) => `screenshot/${encodeURIComponent(fileName)}`);
}

// ------------------------------------------------------------
// Build the row data the template will render, straight from
// extractStepData()'s output for the current and previous runs
// plus the real Gemini aiReport.stepInsights[].insight text.
// ------------------------------------------------------------

export function buildHtmlRows(
  currentMap: Map<string, StepData>,
  previousMap: Map<string, StepData>,
  aiReport: AIReport | null,
  previousAiInsights: Map<string, string> = new Map(),
  historicalStatuses: Map<string, string[]> = new Map()
): HtmlRow[] {

  const rows: HtmlRow[] = [];

  for (const [key, current] of currentMap) {
    const previous = previousMap.get(key);
    const previousStatus = previous?.status || 'No Previous Run';

    let trend: Trend = 'none';

    if (current.status === 'Not Executed') {
      trend = 'blocked';
    } else if (current.status === 'Failed' && previousStatus === 'Failed') {
      trend = 'persist-diff';
    } else if (current.status === 'Failed') {
      trend = 'newfail';
    } else if (current.status === 'Passed' && previousStatus === 'Failed') {
      trend = 'recovered';
    }

    const insight = aiReport?.stepInsights.find(
      (item) => item.testCase === current.testCase && item.step === current.step
    );

    const failureComparison = aiReport?.failureComparisons?.find(
      (item) => item.testCase === current.testCase && item.step === current.step
    );

    if (current.status === 'Failed' && previousStatus === 'Failed') {
      const rawFailureDetailsMatch = Boolean(
        current.failureDetails &&
        previous?.failureDetails &&
        getFailureSignature(current.failureDetails) ===
          getFailureSignature(previous.failureDetails)
      );

      trend = rawFailureDetailsMatch || failureComparison?.result === 'same'
        ? 'persist-same'
        : 'persist-diff';
    }

    const flakyInsight = aiReport?.flakyTests?.find(
      (item) => item.testCase === current.testCase && item.step === current.step
    );
    const flakyReason = flakyInsight?.reason?.trim() || '';
    const isFlaky = flakyReason.length > 0;
    const aiInsight = current.status === 'Passed' && previousStatus === 'Failed'
      ? 'Previous issue resolved: this step previously failed but is now passing successfully.'
      : insight?.insight || '';

    rows.push({
      testCase: current.testCase,
      step: current.step,
      status: current.status,
      duration: formatDuration(current.duration),
      screenshots: [],
      failureDetails: current.failureDetails,
      previousFailureDetails: previous?.failureDetails || '',
      previousAiInsight: previousAiInsights.get(key) || '',
      previousStatus,
      trend,
      aiInsight,
      isFlaky,
      flakyReason,
    });

    void key;
  }

  return rows;
}

// ------------------------------------------------------------
// HTML template
// ------------------------------------------------------------

interface RenderOptions {
  moduleName: string;
  generatedAt: Date;
  previousReportPath: string | null;
  totalDuration: number | string;
  rows: HtmlRow[];
  aiReport: AIReport | null;
}

export function renderHtmlReport(opts: RenderOptions): string {
  const { moduleName, generatedAt, previousReportPath, totalDuration, rows, aiReport } = opts;
  const reportEnvironment = process.env.TEST_ENV || 'Stage';

  const totalSteps = rows.length;
  const passedSteps = rows.filter((r) => r.status === 'Passed').length;
  const failedSteps = rows.filter((r) => r.status === 'Failed').length;
  const notExecutedSteps = rows.filter((r) => r.status === 'Not Executed').length;
  const skippedSteps = rows.filter((r) => r.status === 'Skipped').length;
  const passRate = totalSteps > 0 ? (passedSteps / totalSteps) * 100 : 0;
  const passRateLabel = `${passRate.toFixed(1)}%`;

  const circumference = 2 * Math.PI * 50; // r=50
  const dashOffset = circumference * (1 - passRate / 100);

  const newFailRows = rows.filter((r) => r.trend === 'newfail');
  const runTimestamp = generatedAt.toLocaleString();

  const comparedDateFolder = previousReportPath
    ? getComparedDateFolder(previousReportPath)
    : null;
  const comparedWithLabel = comparedDateFolder
    ? escapeHtml(comparedDateFolder)
    : 'no previous run available';

  const summarySentence =
    `${totalSteps} steps ran in the ${escapeHtml(moduleName)} workflow: ${passedSteps} passed, ` +
    `${failedSteps} failed, ${notExecutedSteps} not executed. ` +
    `Pass rate: ${passRateLabel}.`;

  const aiSummaryLine = aiReport
    ? escapeHtml(aiReport.overallInsight || 'AI analysis not available.')
    : 'AI analysis not available for this run.';

  const aiCountsLine = aiReport
    ? `${aiReport.newFailures.length} new failure(s), ${aiReport.fixedFailures.length} fixed, ` +
      `${aiReport.flakyTests?.length || 0} flaky step(s) flagged this run.`
    : '';

  // -- spotlight cards (real new failures only) --------------
  const spotlightHtml = newFailRows.length
    ? newFailRows
        .map(
          (r) => `
    <div class="fail-card">
      <div class="fail-top">
        <span class="step-name">${escapeHtml(r.step)} <span class="tag-new">New</span></span>
        <span class="duration">${escapeHtml(r.duration)}</span>
      </div>
      ${renderAiBox(r)}
    </div>`
        )
        .join('')
    : `<p style="color:var(--text-faint);font-size:13.5px;">No new failures this run.</p>`;

  // -- table rows ---------------------------------------------
  const tableRowsHtml = rows
    .map((r, i) => {
      const hasError = !!r.failureDetails;
      const rowHtml = `
    <tr class="${hasError ? 'has-detail' : ''}" data-status="${statusKey(r.status)}" data-flaky="${r.isFlaky}" ${
        hasError ? `data-detail="detail-${i}"` : ''
      }>
      <td class="step-cell">${i + 1}</td>
      <td class="step-cell">${escapeHtml(r.step)}</td>
      <td class="dur-cell"><span class="pill ${statusKey(r.status)}">${escapeHtml(r.status)}</span></td>
      <td class="dur-cell">${escapeHtml(r.duration)}</td>
      <td><div class="ai-col">${renderAiBox(r)}</div></td>
      <td class="dur-cell" style="text-align:right;">${hasError ? '<span class="chev">▶</span>' : ''}</td>
      <td class="screenshot-cell">${r.screenshots.length ? r.screenshots.map((screenshot) => `<a class="screenshot-link" href="${screenshot}" target="_blank" rel="noopener">View</a>`).join(' ') : '<span class="dash">—</span>'}</td>
    </tr>`;

      const detailHtml = hasError
        ? `
    <tr class="detail-row" data-status="${statusKey(r.status)}" data-flaky="${r.isFlaky}">
      <td colspan="7"><div class="detail-inner" id="detail-${i}">
        <div class="detail-block"><h4>Failure details</h4><pre>${escapeHtml(r.failureDetails)}</pre></div>
      </div></td>
    </tr>`
        : '';

      return rowHtml + detailHtml;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(moduleName)} — Test Run Report</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">
<style>
  :root{
    --bg:#0A0B0D; --surface:#141519; --surface-2:#1A1C21;
    --border:#25272E; --border-soft:#1E2025;
    --text:#EDEEF0; --text-muted:#8D9099; --text-faint:#5C5F68;
    --accent:#5B7FFF; --accent-soft:rgba(91,127,255,0.12);
    --pass:#34C77B; --pass-soft:rgba(52,199,123,0.12);
    --fail:#F0575A; --fail-soft:rgba(240,87,90,0.12);
    --newfail:#FF4D5E; --newfail-soft:rgba(255,77,94,0.14);
    --warn:#E8A94B; --warn-soft:rgba(232,169,75,0.12);
    --recover:#4FC1E9; --recover-soft:rgba(79,193,233,0.13);
    --persist-diff:#A78BFA; --persist-diff-soft:rgba(167,139,250,0.13);
    --skip:#8D9099; --skip-soft:rgba(141,144,153,0.12);
    --text-secondary:#C7C9CE;
  }
  *{box-sizing:border-box; margin:0; padding:0;}
  body{background:var(--bg); color:var(--text); font-family:'Inter',-apple-system,sans-serif; line-height:1.5; padding:48px 24px 80px;}
  .page{max-width:1080px; margin:0 auto;}
  .header{display:flex; justify-content:space-between; align-items:flex-end; padding-bottom:28px; border-bottom:1px solid var(--border); margin-bottom:36px; gap:24px; flex-wrap:wrap;}
  .header h1{font-size:28px; font-weight:700; letter-spacing:-0.02em;}
  .header .module{color:var(--text-muted); font-size:14px; margin-top:6px;}
  .header .module span{color:var(--text);font-weight:500;}
  .header .meta{text-align:right; font-size:13px; color:var(--text-faint); font-family:'JetBrains Mono',monospace;}
  .summary-row{display:grid; grid-template-columns:1.3fr 1fr; gap:20px; margin-bottom:40px;}
  @media(max-width:720px){.summary-row{grid-template-columns:1fr;}}
  .summary-text{background:var(--surface); border:1px solid var(--border); border-radius:10px; padding:24px 26px;}
  .summary-text h2{font-size:14px; font-weight:600; color:var(--text-muted); margin-bottom:10px;}
  .summary-text p{font-size:14.5px; color:var(--text-secondary); margin-bottom:10px;}
  .summary-text p:last-child{margin-bottom:0;}
  .hero-stat{background:linear-gradient(155deg, var(--surface-2), var(--surface)); border:1px solid var(--border); border-radius:10px; padding:24px 26px; display:flex; flex-direction:column; justify-content:center; align-items:center; text-align:center;}
  .kpi-strip{display:flex; border:1px solid var(--border); border-radius:10px; overflow:hidden; margin-bottom:12px; background:var(--surface);}
  .kpi{flex:1; padding:18px 16px; text-align:center; border-right:1px solid var(--border);}
  .kpi:last-child{border-right:none;}
  .kpi .num{font-family:'JetBrains Mono',monospace; font-size:24px; font-weight:600;}
  .kpi .label{font-size:12px; color:var(--text-muted); margin-top:4px;}
  .kpi.total .num{color:var(--text);} .kpi.passed .num{color:var(--pass);} .kpi.failed .num{color:var(--fail);}
  .kpi.notexec .num{color:var(--warn);} .kpi.skipped .num{color:var(--skip);}
  .dist-bar{display:flex; height:8px; border-radius:4px; overflow:hidden; margin-bottom:44px; border:1px solid var(--border-soft);}
  .dist-bar div{height:100%;}
  .section{margin-bottom:44px;}
  .section-head{display:flex; align-items:baseline; justify-content:space-between; margin-bottom:16px; gap:12px; flex-wrap:wrap;}
  .section-head h2{font-size:17px; font-weight:700; letter-spacing:-0.01em;}
  .section-head .count{font-size:13px; color:var(--text-faint); font-family:'JetBrains Mono',monospace;}
  .ai-lines{display:flex; flex-direction:column; gap:6px;}
  .ai-line{font-size:12.5px; line-height:1.5; color:var(--text-secondary);}
  .ai-tag{display:inline-block; font-size:10.5px; font-weight:700; padding:2px 8px; border-radius:4px; margin-right:6px; white-space:nowrap;}
  .ai-tag.t-fail{color:var(--fail); background:var(--fail-soft);}
  .ai-tag.t-pass{color:var(--pass); background:var(--pass-soft);}
  .ai-tag.t-neutral{color:var(--skip); background:var(--skip-soft);}
  .ai-tag.t-current{color:var(--newfail); background:var(--newfail-soft);}
  .ai-tag.t-rec{color:var(--accent); background:var(--accent-soft);}
  .failure-reason{margin:2px 0 4px; color:var(--text-secondary); white-space:pre-wrap; word-break:break-word;}
  .ai-col{max-width:340px;}
  .ai-col .dash{color:var(--text-faint); font-size:13px;}
  .ai-box{border-left:3px solid transparent; border-radius:6px; padding:10px 12px; background:transparent;}
  .ai-box.trend-recovered{border-left-color:var(--recover); background:var(--recover-soft);}
  .ai-box.trend-newfail{border-left-color:var(--newfail); background:var(--newfail-soft);}
  .ai-box.trend-persist-same{border-left-color:var(--warn); background:var(--warn-soft);}
  .ai-box.trend-persist-diff{border-left-color:var(--persist-diff); background:var(--persist-diff-soft);}
  .ai-box.trend-blocked{border-left-color:var(--skip); background:var(--skip-soft);}
  .legend{display:flex; flex-wrap:wrap; gap:14px 22px; margin-top:14px; padding:14px 16px; background:var(--surface); border:1px solid var(--border); border-radius:10px;}
  .legend-item{display:flex; align-items:center; gap:8px; font-size:12px; color:var(--text-muted);}
  .legend-swatch{width:11px; height:11px; border-radius:3px; flex-shrink:0;}
  .legend-swatch.trend-recovered{background:#35B5D8;}
  .legend-swatch.trend-newfail{background:#F02E55;}
  .legend-swatch.trend-persist-same{background:#D69635;}
  .legend-swatch.trend-persist-diff{background:#9A6BEB;}
  .legend-swatch.trend-blocked{background:var(--skip);}
  .fail-card{background:var(--surface); border:1px solid var(--border); border-left:3px solid var(--newfail); border-radius:8px; padding:18px 20px; margin-bottom:14px;}
  .fail-card .fail-top{display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; gap:12px; flex-wrap:wrap;}
  .fail-card .step-name{font-size:14.5px; font-weight:600;}
  .fail-card .tag-new{font-size:10.5px; font-weight:600; color:var(--newfail); background:var(--newfail-soft); padding:3px 8px; border-radius:20px; margin-left:8px; vertical-align:middle;}
  .fail-card .duration{font-family:'JetBrains Mono',monospace; font-size:12px; color:var(--text-faint);}
  .fail-card .ai-line{font-size:13.5px;}
  .carry-over{background:var(--surface); border:1px solid var(--border); border-left:3px solid var(--warn); border-radius:8px; padding:14px 20px;}
  .carry-over .co-row{display:flex; justify-content:space-between; align-items:center; padding:6px 0; font-size:13.5px; gap:12px; flex-wrap:wrap;}
  .carry-over .co-name{color:var(--text);}
  .carry-over .co-note{color:var(--text-faint); font-size:12.5px;}
  .filter-bar{display:flex; gap:8px; margin-bottom:14px;}
  .filter-btn{font-family:'Inter',sans-serif; font-size:12.5px; font-weight:600; color:var(--text-muted); background:var(--surface); border:1px solid var(--border); padding:6px 14px; border-radius:20px; cursor:pointer; transition:all .12s ease;}
  .filter-btn:hover{color:var(--text); border-color:#33363E;}
  .filter-btn.active{background:var(--accent-soft); border-color:var(--accent); color:var(--accent);}
  .table-wrap{border:1px solid var(--border); border-radius:10px; overflow:hidden; background:var(--surface);}
  table{width:100%; border-collapse:collapse;}
  thead th{text-align:left; font-size:12px; font-weight:600; color:var(--text-muted); padding:13px 16px; border-bottom:1px solid var(--border); background:var(--surface-2);}
  tbody td{padding:13px 16px; font-size:13.5px; border-bottom:1px solid var(--border-soft); vertical-align:top;}
  tbody tr:last-child td{border-bottom:none;}
  tbody tr.has-detail{cursor:pointer;}
  tbody tr.has-detail:hover{background:rgba(255,255,255,0.02);}
  td.step-cell{color:var(--text); font-weight:500; padding-top:14px;}
  td.dur-cell{font-family:'JetBrains Mono',monospace; color:var(--text-faint); font-size:12.5px; padding-top:14px; white-space:nowrap;}
  td.screenshot-cell{font-size:12.5px; padding-top:14px; white-space:nowrap;}
  .screenshot-link{color:var(--accent); font-weight:600; text-decoration:none;}
  .screenshot-link:hover{text-decoration:underline;}
  .dash{color:var(--text-faint);}
  .pill{display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:600; padding:4px 10px; border-radius:20px;}
  .pill::before{content:''; width:6px; height:6px; border-radius:50%;}
  .pill.passed{background:var(--pass-soft); color:var(--pass);} .pill.passed::before{background:var(--pass);}
  .pill.failed{background:var(--fail-soft); color:var(--fail);} .pill.failed::before{background:var(--fail);}
  .pill.notexec{background:var(--warn-soft); color:var(--warn);} .pill.notexec::before{background:var(--warn);}
  .pill.skipped{background:var(--skip-soft); color:var(--skip);} .pill.skipped::before{background:var(--skip);}
  .trend-chip{font-size:10.5px; font-weight:600; padding:3px 8px; border-radius:20px; white-space:nowrap;}
  .trend-chip.recovered{color:var(--recover); background:var(--recover-soft);}
  .trend-chip.newfail{color:var(--newfail); background:var(--newfail-soft);}
  .trend-chip.persist-same{color:var(--warn); background:var(--warn-soft);}
  .trend-chip.persist-diff{color:var(--persist-diff); background:var(--persist-diff-soft);}
  .trend-chip.blocked{color:var(--skip); background:var(--skip-soft);}
  .detail-row td{background:var(--bg); padding:0;}
  .detail-inner{padding:14px 20px 18px 20px; display:none; border-bottom:1px solid var(--border-soft);}
  .detail-inner.open{display:block;}
  .detail-block h4{font-size:11px; color:var(--text-faint); margin-bottom:6px; font-weight:600;}
  .detail-block pre{
    font-family:'JetBrains Mono',monospace; font-size:12px; color:#D7889A;
    background:var(--surface-2); border:1px solid var(--border); border-radius:6px; padding:12px 14px;
    overflow-x:auto; white-space:pre-wrap; word-break:break-word; max-height:160px; overflow-y:auto;
  }
  .chev{color:var(--text-faint); font-size:11px; transition:transform .15s ease;}
  .has-detail.open .chev{transform:rotate(90deg);}
  .footer{margin-top:56px; padding-top:20px; border-top:1px solid var(--border); display:flex; justify-content:space-between; align-items:center; font-size:12px; color:var(--text-faint); flex-wrap:wrap; gap:10px;}
  .footer .brand{color:var(--text-muted);}
</style>
</head>
<body>
<div class="page">

  <div class="header">
    <div>
      <h1>Test Report</h1>
      <div class="module"><span>${escapeHtml(moduleName)}</span> · Environment: ${escapeHtml(reportEnvironment)} · Total execution time: ${escapeHtml(formatTotalDuration(totalDuration))}</div>
    </div>
    <div class="meta">Run: ${escapeHtml(runTimestamp)}<br>Compared with previous run: ${comparedWithLabel}</div>
  </div>

  <div class="summary-row">
    <div class="summary-text">
      <h2>Summary</h2>
      <p>${summarySentence}</p>
      <p>${aiSummaryLine}</p>
      ${aiCountsLine ? `<p>${escapeHtml(aiCountsLine)}</p>` : ''}
    </div>
    <div class="hero-stat">
      <svg width="120" height="120" viewBox="0 0 120 120">
        <circle cx="60" cy="60" r="50" fill="none" stroke="var(--border)" stroke-width="10"/>
        <circle cx="60" cy="60" r="50" fill="none" stroke="#34C77B" stroke-width="10"
          stroke-dasharray="${circumference.toFixed(2)}" stroke-dashoffset="${dashOffset.toFixed(2)}" stroke-linecap="round" transform="rotate(-90 60 60)"/>
        <text x="60" y="56" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="24" font-weight="600" fill="var(--text)">${passRateLabel}</text>
        <text x="60" y="74" text-anchor="middle" font-family="Inter, sans-serif" font-size="10" fill="var(--text-muted)">pass rate</text>
      </svg>
    </div>
  </div>

  <div class="kpi-strip">
    <div class="kpi total"><div class="num">${totalSteps}</div><div class="label">Total steps</div></div>
    <div class="kpi passed"><div class="num">${passedSteps}</div><div class="label">Passed</div></div>
    <div class="kpi failed"><div class="num">${failedSteps}</div><div class="label">Failed</div></div>
    <div class="kpi notexec"><div class="num">${notExecutedSteps}</div><div class="label">Not executed</div></div>
  </div>
  <div class="dist-bar">
    <div style="width:${totalSteps ? (passedSteps / totalSteps) * 100 : 0}%;background:var(--pass);"></div>
    <div style="width:${totalSteps ? (failedSteps / totalSteps) * 100 : 0}%;background:var(--fail);"></div>
    <div style="width:${totalSteps ? (notExecutedSteps / totalSteps) * 100 : 0}%;background:var(--warn);"></div>
    <div style="width:${totalSteps ? (skippedSteps / totalSteps) * 100 : 0}%;background:var(--skip);"></div>
  </div>

  <div class="section" id="all-test-steps">
    <div class="section-head">
      <h2>Failures this run</h2>
      <span class="count">${newFailRows.length} new</span>
    </div>
    <div id="spotlight-body">${spotlightHtml}</div>
  </div>

  <div class="section">
    <div class="section-head">
      <h2>All test steps</h2>
    </div>
    <div class="filter-bar">
      <button class="filter-btn active" data-filter="all">All</button>
      <button class="filter-btn" data-filter="passed">Passed</button>
      <button class="filter-btn" data-filter="failed">Failed</button>
      <button class="filter-btn" data-filter="flaky">Flaky</button>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th style="width:16%">Test ID</th><th style="width:18%">Step</th><th>Status</th><th>Duration</th><th style="width:36%">AI Insight</th><th></th><th>Screenshot</th></tr></thead>
        <tbody id="results-body">${tableRowsHtml}</tbody>
      </table>
    </div>
    <div class="legend">
      <span class="legend-item"><span class="legend-swatch trend-recovered"></span>Recovered — failed last run, passing now</span>
      <span class="legend-item"><span class="legend-swatch trend-newfail"></span>New failure — passed last run, failing now</span>
      <span class="legend-item"><span class="legend-swatch trend-persist-same"></span>Persisting Failure, same cause</span>
      <span class="legend-item"><span class="legend-swatch trend-persist-diff"></span>Persisting Failure, different cause</span>
      <span class="legend-item"><span class="legend-swatch trend-blocked"></span>Blocked by an earlier step</span>
    </div>
  </div>

  <div class="footer">
    <span>Generated ${escapeHtml(runTimestamp)}</span>
    <span class="brand">${escapeHtml(moduleName)} workflow</span>
  </div>

</div>

<script>
document.querySelectorAll('.has-detail').forEach((row) => {
  row.addEventListener('click', () => {
    const id = row.getAttribute('data-detail');
    const detail = document.getElementById(id);
    if (detail) detail.classList.toggle('open');
    row.classList.toggle('open');
  });
});

document.querySelectorAll('.filter-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filter-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const f = btn.getAttribute('data-filter');
    document.querySelectorAll('tr[data-status]').forEach((row) => {
      const show = f === 'all' || f === 'flaky'
        ? f === 'all' || row.getAttribute('data-flaky') === 'true'
        : row.getAttribute('data-status') === f;
      row.style.display = show ? '' : 'none';
      if (row.classList.contains('detail-row') && !show) {
        const d = row.querySelector('.detail-inner');
        if (d) d.classList.remove('open');
      }
    });
    document.querySelectorAll('tr.has-detail').forEach((r) => r.classList.remove('open'));
  });
});

</script>
</body>
</html>`;
}

// Renders the (real-data-only) AI box: previous status, current
// status/failure, and the actual Gemini insight text for that step.
function renderAiBox(row: HtmlRow): string {
  const flakyLine = row.isFlaky
    ? `<div class="ai-line"><span class="ai-tag t-current">Flaky</span> — ${escapeHtml(row.flakyReason)}</div>`
    : '';
  const prevTagClass = row.previousStatus === 'Failed' ? 't-fail' : row.previousStatus === 'Passed' ? 't-pass' : 't-neutral';
  const curIsFailure = row.status === 'Failed';
  const curTagClass = curIsFailure ? 't-current' : row.status === 'Passed' ? 't-pass' : 't-neutral';

  if (row.status === 'Not Executed') {
    const boxClass = row.trend !== 'none' ? ` trend-${row.trend}` : '';
    const reason = row.aiInsight
      ? row.aiInsight.replace(/^Reason:\s*/i, '').trim()
      : 'AI analysis not available';
    return `<div class="ai-box${boxClass}"><div class="ai-lines"><div class="ai-line"><span class="ai-tag t-neutral">Previous Run: ${escapeHtml(row.previousStatus)}</span></div><div class="ai-line"><span class="ai-tag t-neutral">Current Status: Not Executed</span></div><div class="ai-line"><span class="ai-tag t-neutral">Reason</span> — ${escapeHtml(reason)}</div>${flakyLine}</div></div>`;
  }

  if (
    row.status === 'Passed' &&
    row.previousStatus === 'Passed'
  ) {
    if (!row.isFlaky) {
      return '<span class="ai-col dash">—</span>';
    }

    const boxClass = row.trend !== 'none' ? ` trend-${row.trend}` : '';
    return `<div class="ai-box${boxClass}"><div class="ai-lines">${flakyLine}</div></div>`;
  }

  if (row.trend === 'none' && !row.aiInsight) {
    if (!row.isFlaky) {
      return '<span class="ai-col dash">—</span>';
    }

    const boxClass = row.trend !== 'none' ? ` trend-${row.trend}` : '';
    return `<div class="ai-box${boxClass}"><div class="ai-lines"><div class="ai-line"><span class="ai-tag t-neutral">Previous Run: ${escapeHtml(row.previousStatus)}</span></div><div class="ai-line"><span class="ai-tag ${curTagClass}">Current Status: ${escapeHtml(row.status)}</span></div>${flakyLine}</div></div>`;
  }

  const boxClass = row.trend !== 'none' ? ` trend-${row.trend}` : '';

  let html = `<div class="ai-box${boxClass}"><div class="ai-lines">`;

  if (row.status === 'Failed') {
    const currentFailure = getAiSection(
      row.aiInsight,
      'Current Failure',
      ['Likely Cause', 'Recommendation', 'Risk']
    ) || 'AI analysis not available';

    // Recommendation output is temporarily disabled in favor of risk visibility.
    const risk = getAiSection(
      row.aiInsight,
      'Risk',
      []
    ) || 'AI analysis not available';

    const previousReason = row.previousStatus === 'Failed'
      ? getAiSection(
          row.previousAiInsight,
          'Current Failure',
          ['Likely Cause', 'Recommendation', 'Risk']
        ) || 'AI analysis not available'
      : '';

    html += `<div class="ai-line"><span class="ai-tag ${prevTagClass}">Previous Run: ${escapeHtml(row.previousStatus)}</span>${previousReason ? ` — ${escapeHtml(previousReason)}` : ''}</div>`;
    html += `<div class="ai-line"><span class="ai-tag t-current">Current Failure</span> — ${escapeHtml(currentFailure)}</div>`;
    html += `<div class="ai-line"><span class="ai-tag t-rec">Risk</span> — ${escapeHtml(risk)}</div>`;
    html += flakyLine;
    html += `</div></div>`;
    return html;
  }

  html += `<div class="ai-line"><span class="ai-tag ${prevTagClass}">Previous Run: ${escapeHtml(row.previousStatus)}</span></div>`;
  html += `<div class="ai-line"><span class="ai-tag ${curTagClass}">${curIsFailure ? 'Current Failure' : `Current Status: ${escapeHtml(row.status)}`}</span></div>`;
  if (row.aiInsight) {
    const isPlainInsight = /Previous issue resolved|Step executed successfully/i.test(row.aiInsight);
    const isRecoveredFromNotExecuted =
      row.previousStatus === 'Not Executed' && row.status === 'Passed';
    html += isPlainInsight || isRecoveredFromNotExecuted
      ? `<div class="ai-line">${escapeHtml(row.aiInsight)}</div>`
      : `<div class="ai-line">${escapeHtml(row.aiInsight)}</div>`;
  }
  html += flakyLine;
  html += `</div></div>`;
  return html;
}

// ------------------------------------------------------------
// Entry point — same signature shape as your createExcelReport,
// so it can be called right alongside it in main().
// ------------------------------------------------------------

export function createHtmlReport(
  currentMap: Map<string, StepData>,
  previousMap: Map<string, StepData>,
  outputPath: string,
  moduleName: string,
  previousReportPath: string | null,
  aiReport: AIReport | null,
  previousAiInsights: Map<string, string> = new Map(),
  historicalStatuses: Map<string, string[]> = new Map(),
  totalDuration: number | string = ''
): void {
  const rows = buildHtmlRows(currentMap, previousMap, aiReport, previousAiInsights, historicalStatuses);
  const screenshotFolder = path.join(path.dirname(outputPath), 'screenshot');

  for (const row of rows) {
    if (row.status === 'Failed') {
      row.screenshots = getScreenshotLinks(row.step, screenshotFolder);
    }
  }

  const html = renderHtmlReport({
    moduleName,
    generatedAt: new Date(),
    previousReportPath,
    totalDuration,
    rows,
    aiReport,
  });

  fs.writeFileSync(outputPath, html, 'utf-8');
}