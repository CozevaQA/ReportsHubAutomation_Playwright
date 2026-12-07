import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import { execFileSync } from 'child_process';

const reportEnvironment = process.env.environment || 'Stage';
const reportsRoot = path.resolve('reports', reportEnvironment.toLowerCase());
const recipient = process.env.REPORT_EMAIL_TO || 'mdey@cozeva.com';
const outlookScript = path.resolve(
  'src/generate-report/send-outlook-email.ps1'
);

function findLatestHtmlReport(): string {
  const reportFiles: string[] = [];

  if (!fs.existsSync(reportsRoot)) {
    throw new Error(`Reports folder not found: ${reportsRoot}`);
  }

  for (const moduleName of fs.readdirSync(reportsRoot)) {
    const modulePath = path.join(reportsRoot, moduleName);

    if (!fs.statSync(modulePath).isDirectory()) {
      continue;
    }

    for (const dateFolder of fs.readdirSync(modulePath)) {
      const datePath = path.join(modulePath, dateFolder);

      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFolder) || !fs.statSync(datePath).isDirectory()) {
        continue;
      }

      for (const fileName of fs.readdirSync(datePath)) {
        if (
          moduleName !== 'auth.setup' &&
          /^Test-Report_.+\.html$/i.test(fileName)
        ) {
          reportFiles.push(path.join(datePath, fileName));
        }
      }
    }
  }

  const latestReport = reportFiles
    .map((filePath) => ({
      filePath,
      modifiedAt: fs.statSync(filePath).mtimeMs,
    }))
    .sort((left, right) => right.modifiedAt - left.modifiedAt)[0];

  if (!latestReport) {
    throw new Error('No generated HTML report was found to email.');
  }

  return latestReport.filePath;
}

function formatReportDate(reportPath: string): string {
  const reportDate = path.basename(path.dirname(reportPath));
  const dateMatch = reportDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);

  if (!dateMatch) {
    throw new Error(`Invalid report date folder: ${reportDate}`);
  }

  return `${dateMatch[2]}-${dateMatch[3]}-${dateMatch[1]}`;
}

function getSummaryPath(reportPath: string): string {
  const reportName = path.basename(reportPath, '.html');
  const timestamp = reportName.replace(/^Test-Report_/, '');
  return path.join(
    path.dirname(reportPath),
    'artifacts',
    `report-summary_${timestamp}.json`
  );
}

function toPowerShellString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function createReportArchive(reportPath: string): string {
  const reportFolder = path.dirname(reportPath);
  const screenshotFolder = path.join(reportFolder, 'screenshot');
  const archivePath = path.join(
    reportFolder,
    `${path.basename(reportPath, '.html')}.zip`,
  );
  const pathsToArchive = [reportPath];

  if (fs.existsSync(screenshotFolder)) {
    pathsToArchive.push(screenshotFolder);
  }

  const archivePaths = pathsToArchive
    .map(toPowerShellString)
    .join(', ');

  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      `Compress-Archive -Path @(${archivePaths}) -DestinationPath ${toPowerShellString(archivePath)} -Force`,
    ],
    { stdio: 'inherit' },
  );

  return archivePath;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function readNewFailures(reportPath: string): string[] {
  const summaryPath = getSummaryPath(reportPath);

  if (!fs.existsSync(summaryPath)) {
    throw new Error(`Report summary not found: ${summaryPath}`);
  }

  const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf-8')) as {
    newFailures?: unknown;
    newFailureDetails?: unknown;
  };

  const newFailures = Array.isArray(summary.newFailures)
    ? summary.newFailures.filter(
        (failure): failure is string => typeof failure === 'string'
      )
    : [];

  return [...new Set(newFailures)];
}

function readFailedTestCases(reportPath: string): string[] {
  const summaryPath = getSummaryPath(reportPath);
  const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf-8')) as {
    failedTestCases?: unknown;
  };

  return Array.isArray(summary.failedTestCases)
    ? summary.failedTestCases.filter(
        (failure): failure is string => typeof failure === 'string'
      )
    : [];
}

interface NewFailureDetail {
  testId?: number;
  testCase: string;
  step: string;
  duration: string;
  previousStatus: string;
  currentFailure: string;
  risk: string;
  flakyReason: string;
}

interface FlakyFailure {
  testCase: string;
  step: string;
  reason: string;
}

interface HtmlFailureDetail {
  testId: number;
  step: string;
  currentFailure: string;
}

function decodeHtml(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function readHtmlTestIds(reportPath: string): Map<string, number> {
  const html = fs.readFileSync(reportPath, 'utf-8');
  const ids = new Map<string, number>();
  const rowPattern = /<td class="step-cell">(\d+)<\/td>\s*<td class="step-cell">([\s\S]*?)<\/td>/g;

  for (const match of html.matchAll(rowPattern)) {
    ids.set(decodeHtml(match[2].trim()), Number(match[1]));
  }

  return ids;
}

function readHtmlFailureDetails(reportPath: string): HtmlFailureDetail[] {
  const html = fs.readFileSync(reportPath, 'utf-8');
  const details: HtmlFailureDetail[] = [];
  const rowPattern = /<tr class="[^"]*" data-status="failed"[^>]*>\s*<td class="step-cell">(\d+)<\/td>\s*<td class="step-cell">([\s\S]*?)<\/td>[\s\S]*?<td><div class="ai-col">([\s\S]*?)<\/div><\/td>/g;

  for (const match of html.matchAll(rowPattern)) {
    const failureMatch = match[3].match(
      /<span class="ai-tag t-current">Current Failure<\/span>\s*—\s*([\s\S]*?)<\/div>/
    );

    details.push({
      testId: Number(match[1]),
      step: decodeHtml(match[2].trim()),
      currentFailure: failureMatch
        ? decodeHtml(failureMatch[1].trim())
        : 'AI analysis not available',
    });
  }

  return details;
}

function normalizeFailureReason(value: string): string {
  const reason = value.trim();

  if (
    !reason ||
    /^(Error:|Locator:|Expected:|Call log:|at\s)/i.test(reason) ||
    reason.includes('expect(locator)') ||
    reason.includes('Timeout:')
  ) {
    return 'AI analysis not available';
  }

  return reason;
}

function readNewFailureDetails(reportPath: string): NewFailureDetail[] {
  const summaryPath = getSummaryPath(reportPath);

  const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf-8')) as {
    newFailureDetails?: unknown;
  };

  if (!Array.isArray(summary.newFailureDetails)) {
    return [];
  }

  const htmlTestIds = readHtmlTestIds(reportPath);
  const details = summary.newFailureDetails.filter(
    (failure): failure is NewFailureDetail =>
      typeof failure === 'object' &&
      failure !== null &&
      (typeof (failure as NewFailureDetail).testId === 'number' ||
        typeof (failure as NewFailureDetail).testId === 'undefined') &&
      typeof (failure as NewFailureDetail).testCase === 'string' &&
      typeof (failure as NewFailureDetail).step === 'string' &&
      typeof (failure as NewFailureDetail).duration === 'string' &&
      typeof (failure as NewFailureDetail).previousStatus === 'string' &&
      typeof (failure as NewFailureDetail).currentFailure === 'string' &&
      typeof (failure as NewFailureDetail).risk === 'string' &&
      typeof (failure as NewFailureDetail).flakyReason === 'string'
  );

  return details.map((failure) => ({
    ...failure,
    testId: failure.testId ?? htmlTestIds.get(failure.step),
  }));
}

function readFlakyFailures(reportPath: string): FlakyFailure[] {
  const summaryPath = getSummaryPath(reportPath);

  const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf-8')) as {
    flakyFailures?: unknown;
  };

  if (!Array.isArray(summary.flakyFailures)) {
    return [];
  }

  return summary.flakyFailures.filter(
    (failure): failure is FlakyFailure =>
      typeof failure === 'object' &&
      failure !== null &&
      typeof (failure as FlakyFailure).testCase === 'string' &&
      typeof (failure as FlakyFailure).step === 'string' &&
      typeof (failure as FlakyFailure).reason === 'string'
  );
}

function readExecutionSummary(reportPath: string): {
  totalTest: number;
  totalPassed: number;
  totalFailed: number;
  passRate: number;
  newFailed: number;
} {
  const html = fs.readFileSync(reportPath, 'utf-8');
  const summaryMatch = html.match(
    /(\d+)\s+steps ran in the .*? workflow:\s*(\d+)\s+passed,\s*(\d+)\s+failed,\s*(\d+)\s+not executed/i
  );

  const totalTest = summaryMatch ? Number(summaryMatch[1]) : 0;
  const totalPassed = summaryMatch ? Number(summaryMatch[2]) : 0;
  const totalFailed = summaryMatch ? Number(summaryMatch[3]) : 0;
  const passRate = totalTest > 0 ? Number(((totalPassed / totalTest) * 100).toFixed(1)) : 0;

  return {
    totalTest,
    totalPassed,
    totalFailed,
    passRate,
    newFailed: 0,
  };
}

function buildFailureEmailBody(
  reportPath: string,
  failures: string[],
  failureDetails: NewFailureDetail[],
  existingFailures: string[]
): string {
  const summary = readExecutionSummary(reportPath);
  const summaryWithNewFailures = {
    ...summary,
    newFailed: failures.length,
  };
  const htmlFailureDetails = readHtmlFailureDetails(reportPath);

  const rows = failureDetails.length > 0
    ? failureDetails.map((failure, index) => {
        const detail = htmlFailureDetails.find((item) => item.step === failure.step);
        return `
          <tr>
            <td style="border:1px solid #c9cdd2;padding:12px 14px;vertical-align:top;">${detail?.testId ?? failure.testId ?? index + 1}</td>
            <td style="border:1px solid #c9cdd2;padding:12px 14px;vertical-align:top;">${escapeHtml(detail?.step ?? failure.step)}</td>
            <td style="border:1px solid #c9cdd2;padding:12px 14px;vertical-align:top;color:#b3261e;font-weight:700;">Failed</td>
            <td style="border:1px solid #c9cdd2;padding:12px 14px;vertical-align:top;">${escapeHtml(detail?.currentFailure ?? failure.currentFailure)}</td>
            </tr>`;
      }).join('')
    : failures.map((failure, index) => {
        const detail = htmlFailureDetails.find((item) =>
          failure.endsWith(` - ${item.step}`) || failure.endsWith(` > ${item.step}`)
        );

        return `
        <tr>
          <td style="border:1px solid #c9cdd2;padding:12px 14px;vertical-align:top;">${detail?.testId ?? index + 1}</td>
          <td style="border:1px solid #c9cdd2;padding:12px 14px;vertical-align:top;">${escapeHtml(detail?.step ?? failure)}</td>
          <td style="border:1px solid #c9cdd2;padding:12px 14px;vertical-align:top;color:#b3261e;font-weight:700;">Failed</td>
          <td style="border:1px solid #c9cdd2;padding:12px 14px;vertical-align:top;">${escapeHtml(detail?.currentFailure ?? 'AI analysis not available')}</td>
        </tr>`;
      }).join('');

  const hasNewFailures = failures.length > 0;
  const existingRows = existingFailures.map((failure, index) => {
    const detail = htmlFailureDetails.find((item) =>
      failure.endsWith(` - ${item.step}`)
    );

    return `
        <tr>
          <td style="border:1px solid #c9cdd2;padding:12px 14px;vertical-align:top;">${detail?.testId ?? index + 1}</td>
          <td style="border:1px solid #c9cdd2;padding:12px 14px;vertical-align:top;">${escapeHtml(detail?.step ?? failure)}</td>
          <td style="border:1px solid #c9cdd2;padding:12px 14px;vertical-align:top;color:#b3261e;font-weight:700;">Failed</td>
          <td style="border:1px solid #c9cdd2;padding:12px 14px;vertical-align:top;">${escapeHtml(detail?.currentFailure ?? 'AI analysis not available')}</td>
          </tr>`;
  }).join('');

  const existingFailureSection = existingFailures.length > 0
    ? `
      <h3 style="font-size:18px;margin:24px 0 12px;color:#b3261e;font-weight:700;">Existing Failure</h3>
      <table style="width:100%;border-collapse:collapse;font:16px Arial,sans-serif;color:#202124;">
        <thead>
          <tr style="background:#1f2025;color:#ffffff;text-align:left;">
            <th style="border:1px solid #1f2025;padding:12px 14px;width:12%;">Test ID</th>
            <th style="border:1px solid #1f2025;padding:12px 14px;width:38%;">Step</th>
            <th style="border:1px solid #1f2025;padding:12px 14px;width:14%;">Status</th>
            <th style="border:1px solid #1f2025;padding:12px 14px;width:36%;">Failure Reason</th>
          </tr>
        </thead>
        <tbody>${existingRows}</tbody>
      </table>`
    : `
      <h3 style="font-size:18px;margin:24px 0 12px;color:#b3261e;font-weight:700;">Existing Failure</h3>
      <p style="margin:0;font-size:15px;color:#5f6368;">No existing failure</p>`;

  const failureSection = hasNewFailures
    ? `
      <h3 style="font-size:18px;margin:24px 0 12px;color:#b3261e;font-weight:700;">New Failure</h3>
      <table style="width:100%;border-collapse:collapse;font:16px Arial,sans-serif;color:#202124;">
        <thead>
          <tr style="background:#1f2025;color:#ffffff;text-align:left;">
            <th style="border:1px solid #1f2025;padding:12px 14px;width:12%;">Test ID</th>
            <th style="border:1px solid #1f2025;padding:12px 14px;width:38%;">Step</th>
            <th style="border:1px solid #1f2025;padding:12px 14px;width:14%;">Status</th>
            <th style="border:1px solid #1f2025;padding:12px 14px;width:36%;">Failure Reason</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>`
    : `
      <h3 style="font-size:18px;margin:24px 0 12px;color:#b3261e;font-weight:700;">New Failure</h3>
      <p style="margin:0;font-size:15px;color:#5f6368;">No new failure</p>`;

  return `
    <div style="font-family:Arial,sans-serif;color:#202124;max-width:760px;line-height:1.5;">
      <p style="margin:0 0 16px;font-size:15px;color:#1f2025;">Hi Team,</p>
      <p style="margin:0 0 18px;font-size:15px;color:#1f2025;">The ReportsHub Automation Test suite execution has been completed successfully in <strong>${escapeHtml(reportEnvironment)}</strong>.</p>

      <h3 style="font-size:18px;margin:0 0 10px;color:#137333;font-weight:700;">Execution Summary</h3>
      <table style="width:420px;max-width:100%;border-collapse:collapse;table-layout:fixed;font:16px Arial,sans-serif;margin-bottom:20px;">
        <tbody>
          <tr>
            <td style="border:1px solid #dfe7f0;padding:10px 12px;background:#f5f7fb;font-weight:700;width:45%;color:#334155;">Total Test</td>
            <td style="border:1px solid #dfe7f0;padding:10px 12px;color:#1f2937;font-weight:600;">${summaryWithNewFailures.totalTest}</td>
          </tr>
          <tr>
            <td style="border:1px solid #dfe7f0;padding:10px 12px;background:#eefbf4;font-weight:700;color:#17673c;">Total Passed</td>
            <td style="border:1px solid #dfe7f0;padding:10px 12px;color:#17673c;font-weight:700;">${summaryWithNewFailures.totalPassed}</td>
          </tr>
          <tr>
            <td style="border:1px solid #f2d5d5;padding:10px 12px;background:#fff4f4;font-weight:700;color:#9b1c1c;">Total Failed</td>
            <td style="border:1px solid #f2d5d5;padding:10px 12px;color:#9b1c1c;font-weight:700;">${summaryWithNewFailures.totalFailed}</td>
          </tr>
          <tr>
            <td style="border:1px solid #f2d5d5;padding:10px 12px;background:#fff4f4;font-weight:700;color:#b3261e;">New Failed</td>
            <td style="border:1px solid #f2d5d5;padding:10px 12px;color:${summaryWithNewFailures.newFailed > 0 ? '#b3261e' : '#1f2025'};font-weight:700;">${summaryWithNewFailures.newFailed}</td>
          </tr>
          <tr>
            <td style="border:1px solid #d7e5d8;padding:10px 12px;background:#edf9ee;font-weight:700;color:#137333;">Pass Rate</td>
            <td style="border:1px solid #d7e5d8;padding:10px 12px;color:#137333;font-weight:800;">${summaryWithNewFailures.passRate}%</td>
          </tr>
        </tbody>
      </table>

      ${failureSection}

      ${existingFailureSection}

      <p style="font-size:15px;margin-top:24px;color:#1f2025;">The complete HTML automation report is attached to this email.</p>
    </div>`;
}

async function main(): Promise<void> {
  if (process.argv.includes('--verify')) {
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        outlookScript,
        '-Recipient',
        recipient,
        '-Subject',
        'Reports Hub email verification',
        '-Body',
        'Outlook profile verification. No email was sent.',
      ],
      { stdio: 'inherit' }
    );
    console.log('Classic Outlook profile is available.');
    return;
  }

  const testOnly = process.argv.includes('--test');
  const reportPath = testOnly ? '' : findLatestHtmlReport();
  const newFailures = testOnly ? [] : readNewFailures(reportPath);
  const newFailureDetails = testOnly ? [] : readNewFailureDetails(reportPath);
  const failedTestCases = testOnly ? [] : readFailedTestCases(reportPath);
  const newFailureKeys = new Set(
    [
      ...newFailureDetails.map((failure) => `${failure.testCase} - ${failure.step}`),
      ...newFailures.map((failure) => failure.replace(' > ', ' - ')),
    ]
  );
  const existingFailures = failedTestCases.filter(
    (failure) => !newFailureKeys.has(failure)
  );

  const reportDate = testOnly
    ? formatReportDate(
        path.join('reports', 'test', new Date().toISOString().slice(0, 10))
      )
    : formatReportDate(reportPath);
  const subject = `Reports Hub Automation Report ${reportDate}`;
  const body = testOnly
    ? '<p style="font-family:Arial,sans-serif;">This is a test email from classic Outlook. Report generation was not run.</p>'
    : buildFailureEmailBody(reportPath, newFailures, newFailureDetails, existingFailures);

  const argumentsForPowerShell = [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    outlookScript,
    '-Recipient',
    recipient,
    '-Subject',
    subject,
    '-Body',
    body,
    '-IsBodyHtml',
  ];

  if (reportPath) {
    const reportArchivePath = createReportArchive(reportPath);
    argumentsForPowerShell.push('-AttachmentPath', reportArchivePath);
  }

  execFileSync('powershell.exe', argumentsForPowerShell, {
    stdio: 'inherit',
  });
}

main().catch((error) => {
  console.error('Report email failed:');
  console.error(error);
  process.exit(1);
});
