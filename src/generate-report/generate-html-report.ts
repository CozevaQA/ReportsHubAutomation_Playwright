import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import ExcelJS from 'exceljs';

import {
  generateAIReport,
  StepComparison,
  AIReport,
} from '../ai/gemini-report';

import { createHtmlReport } from './html-report';

// ============================================================
// CONFIGURATION
// ============================================================

const INPUT_JSON = path.resolve(
  'test-results/results.json'
);

const reportEnvironment = (process.env.TEST_ENV || 'Stage').toLowerCase();
const REPORTS_ROOT = path.resolve(
  'reports',
  reportEnvironment
);

function createReportLogger(logPath: string) {
  const format = (level: string, args: unknown[]) => {
    const timestamp = new Date().toISOString();
    const message = args
      .map((arg) => typeof arg === 'string' ? arg : JSON.stringify(arg, null, 2))
      .join(' ');
    return `[${timestamp}] ${level} ${message}\n`;
  };

  return {
    info: (...args: unknown[]) => {
      const entry = format('INFO', args);
      console.log(...args);
      fs.appendFileSync(logPath, entry, 'utf-8');
    },
    warn: (...args: unknown[]) => {
      const entry = format('WARN', args);
      console.warn(...args);
      fs.appendFileSync(logPath, entry, 'utf-8');
    },
    error: (...args: unknown[]) => {
      const entry = format('ERROR', args);
      console.error(...args);
      fs.appendFileSync(logPath, entry, 'utf-8');
    },
  };
}

// ============================================================
// COLORS
// ============================================================

const COLORS = {
  HEADER: '4472C4',
  SECTION_BLUE: '2E75B6',
  FAILED_HEADER: 'C00000',

  WHITE: 'FFFFFF',
  BLACK: '000000',

  PASSED_TEXT: '008000',
  PASSED_FILL: 'E2EFDA',

  FAILED_TEXT: 'FF0000',
  FAILED_FILL: 'FCE4E4',

  SKIPPED_TEXT: 'C65911',
  SKIPPED_FILL: 'FDEBD3',

  NOT_EXECUTED_TEXT: '666666',
  NOT_EXECUTED_FILL: 'EFEFEF',

  ALTERNATE_ROW: 'F2F2F2',

  BORDER: 'A6A6A6',
};

// ============================================================
// TIMESTAMP
// ============================================================

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function getDateFolder(date: Date): string {
  return `${date.getFullYear()}-${pad(
    date.getMonth() + 1
  )}-${pad(date.getDate())}`;
}

function getTimestampString(date: Date): string {
  return `${getDateFolder(date)}_${pad(
    date.getHours()
  )}-${pad(date.getMinutes())}-${pad(
    date.getSeconds()
  )}`;
}

// ============================================================
// DURATION
// ============================================================

function formatDuration(
  duration: number | string | undefined
): string {
  if (
    duration === undefined ||
    duration === null ||
    duration === ''
  ) {
    return '';
  }

  const milliseconds =
    typeof duration === 'number'
      ? duration
      : Number(duration);

  if (
    Number.isNaN(milliseconds) ||
    milliseconds <= 0
  ) {
    return '';
  }

  return `${(
    milliseconds / 1000
  ).toFixed(1)}s`;
}

// ============================================================
// MODULE NAME
// ============================================================

function getModuleName(data: any): string {
  const suite = data.suites?.find(
    (candidate: { file?: string }) => !/auth\.setup\.ts$/i.test(candidate.file || '')
  ) || data.suites?.[0];

  const fileName =
    suite?.file ||
    suite?.specs?.[0]?.file ||
    'unknown';

  const fileWithoutExtension =
    path.basename(
      fileName,
      path.extname(fileName)
    );

  return fileWithoutExtension.replace(
    /\.(spec|test)$/i,
    ''
  );
}

function getTestDuration(data: any): number | string {
  for (const suite of data.suites || []) {
    for (const spec of suite.specs || []) {
      const duration = spec.tests?.[0]?.results?.[0]?.duration;
      if (duration !== undefined && duration !== null) {
        return duration;
      }
    }
  }

  return '';
}

function getInsightSection(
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

// ============================================================
// FIND LATEST PREVIOUS REPORT
// ============================================================

function findPreviousReport(
  moduleName: string,
  todayFolder: string,
  currentFile: string
): string | null {

  const moduleFolder =
    path.join(
      REPORTS_ROOT,
      moduleName
    );

  if (
    !fs.existsSync(moduleFolder)
  ) {
    return null;
  }

  const dateFolders =
    fs
      .readdirSync(moduleFolder)
      .filter((item) => {

        const fullPath =
          path.join(
            moduleFolder,
            item
          );

        return (
          fs.statSync(fullPath).isDirectory() &&
          /^\d{4}-\d{2}-\d{2}$/.test(item)
        );
      })
      .sort();

  const previousDates =
    dateFolders.filter(
      (date) =>
        date < todayFolder
    );

  if (
    previousDates.length > 0
  ) {

    const latestPreviousDate =
      previousDates[
        previousDates.length - 1
      ];

    const previousDateFolder =
      path.join(
        moduleFolder,
        latestPreviousDate
      );

    const previousResultsFolder = getArtifactsFolder(previousDateFolder);

    const previousFiles =
      fs
        .readdirSync(
          previousResultsFolder
        )
        .filter((file) =>
          /^results_.+\.json$/i.test(file)
        )
        .sort();

    if (
      previousFiles.length > 0
    ) {

      return path.join(
        previousResultsFolder,
        previousFiles[
          previousFiles.length - 1
        ]
      );
    }
  }

  const todayPath =
    path.join(
      moduleFolder,
      todayFolder
    );

  const todayResultsFolder = getArtifactsFolder(todayPath);

  if (
    !fs.existsSync(todayResultsFolder)
  ) {
    return null;
  }

  const todayFiles =
    fs
      .readdirSync(todayResultsFolder)
      .filter((file) =>
        /^results_.+\.json$/i.test(file)
      )
      .sort()
      .filter(
        (file) =>
          path.resolve(
            todayResultsFolder,
            file
          ) !== path.resolve(
            currentFile
          )
      );

  if (
    todayFiles.length > 0
  ) {

    return path.join(
      todayResultsFolder,
      todayFiles[
        todayFiles.length - 1
      ]
    );
  }

  return null;
}

// ============================================================
// FIND FLAKY TESTS FROM HISTORICAL REPORTS
// ============================================================

function getDateFolderPaths(
  moduleFolder: string
): string[] {
  return fs
    .readdirSync(moduleFolder)
    .filter((item) => {
      const fullPath =
        path.join(
          moduleFolder,
          item
        );

      return (
        fs.statSync(fullPath).isDirectory() &&
        /^\d{4}-\d{2}-\d{2}$/.test(item)
      );
    })
    .sort();
}

function getArtifactsFolder(folderPath: string): string {
  const artifactsFolder = path.join(folderPath, 'artifacts');
  return fs.existsSync(artifactsFolder) ? artifactsFolder : folderPath;
}

function getLatestReportFile(
  folderPath: string
): string | null {
  const artifactFolder = getArtifactsFolder(folderPath);
  const files =
    fs
      .readdirSync(artifactFolder)
      .filter((file) =>
        /^results_.+\.json$/i.test(file)
      )
      .sort();

  if (files.length === 0) {
    return null;
  }

  return path.join(
    artifactFolder,
    files[files.length - 1]
  );
}

function getReportFilesForFlakyDetection(
  moduleName: string,
  todayFolder: string
): string[] {

  const moduleFolder =
    path.join(
      REPORTS_ROOT,
      moduleName
    );

  if (
    !fs.existsSync(moduleFolder)
  ) {
    return [];
  }

  const todayPath =
    path.join(
      moduleFolder,
      todayFolder
    );

  const previousDates =
    getDateFolderPaths(moduleFolder).filter(
      (date) =>
        date < todayFolder
    );

  if (
    previousDates.length >= 5
  ) {
    const previousFoldersToUse =
      previousDates.slice(
        -5
      );

    const candidateFiles: string[] =
      previousFoldersToUse
        .map((date) => {
          const datePath =
            path.join(
              moduleFolder,
              date
            );

          return getLatestReportFile(datePath);
        })
        .filter(
          (file): file is string =>
            !!file
        );

    if (
      fs.existsSync(todayPath)
    ) {
      const currentFile =
        getLatestReportFile(todayPath);

      if (currentFile) {
        candidateFiles.push(currentFile);
      }
    }

    return candidateFiles;
  }

  if (
    !fs.existsSync(todayPath)
  ) {
    return [];
  }

  const todayFiles =
    fs
      .readdirSync(todayPath)
      .filter((file) =>
        /^results_.+\.json$/i.test(file)
      )
      .sort();

  if (previousDates.length === 0) {
    return todayFiles.length >= 5
      ? todayFiles
          .slice(-5)
          .map((file) =>
            path.join(
              todayPath,
              file
            )
          )
      : [];
  }

  return [];
}

function getModuleReportFiles(
  moduleName: string,
  todayFolder: string
): string[] {

  const moduleFolder =
    path.join(
      REPORTS_ROOT,
      moduleName
    );

  if (
    !fs.existsSync(moduleFolder)
  ) {
    return [];
  }

  const todayPath =
    path.join(
      moduleFolder,
      todayFolder
    );

  const previousDates =
    getDateFolderPaths(moduleFolder).filter(
      (date) =>
        date < todayFolder
    );

  if (
    previousDates.length >= 5
  ) {
    const previousFoldersToUse =
      previousDates.slice(
        -5
      );

    const candidateFiles: string[] =
      previousFoldersToUse
        .map((date) => {
          const datePath =
            path.join(
              moduleFolder,
              date
            );

          return getLatestReportFile(datePath);
        })
        .filter(
          (file): file is string =>
            !!file
        );

    if (
      fs.existsSync(todayPath)
    ) {
      const currentFile =
        getLatestReportFile(todayPath);

      if (currentFile) {
        candidateFiles.push(currentFile);
      }
    }

    return candidateFiles;
  }

  if (
    !fs.existsSync(todayPath)
  ) {
    return [];
  }

  const todayFiles =
    fs
      .readdirSync(todayPath)
      .filter((file) =>
        /^results_.+\.json$/i.test(file)
      )
      .sort();

  if (previousDates.length === 0) {
    return todayFiles.length >= 5
      ? todayFiles
          .slice(-5)
          .map((file) =>
            path.join(
              todayPath,
              file
            )
          )
      : [];
  }

  return [];
}

function getHistoricalStepStatuses(
  moduleName: string,
  todayFolder: string
): Map<string, string[]> {

  const histories =
    new Map<string, string[]>();

  const reportFiles =
    getModuleReportFiles(
      moduleName,
      todayFolder
    );

  for (
    const reportFile of reportFiles
  ) {

    try {

      const reportData =
        JSON.parse(
          fs.readFileSync(
            reportFile,
            'utf-8'
          )
        );

      for (
        const [stepKey, stepData] of extractStepData(
          reportData
        )
      ) {

        histories.set(
          stepKey,
          [
            ...(
              histories.get(stepKey) ||
              []
            ),
            stepData.status,
          ]
        );
      }

    } catch {
      continue;
    }
  }

  return histories;
}

function findFlakyTests(
  moduleName: string,
  todayFolder: string
): string[] {

  const reportFiles =
    getReportFilesForFlakyDetection(
      moduleName,
      todayFolder
    );

  if (
    reportFiles.length === 0
  ) {
    return [];
  }

  return [];
}

// ============================================================
// EXTRACT TEST STEPS FROM SOURCE
// ============================================================

function getStepsFromSource(
  data: any,
  fileName: string
): string[] {

  let testDir =
    data.config?.rootDir ||
    'tests';

  if (
    !testDir.endsWith('tests')
  ) {

    testDir =
      path.join(
        testDir,
        'tests'
      );
  }

  const filePath =
    path.resolve(
      testDir,
      fileName
    );

  if (
    !fs.existsSync(filePath)
  ) {

    console.warn(
      `Test file not found: ${filePath}`
    );

    return [];
  }

  const source =
    fs.readFileSync(
      filePath,
      'utf-8'
    );

  const sourceWithoutComments =
    source
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');

  const loopValues = new Map<string, string[]>();
  const loopPattern = /for\s*\(\s*const\s+(\w+)\s+of\s*\[([\s\S]*?)\]\s*\)/g;
  let loopMatch;

  while ((loopMatch = loopPattern.exec(sourceWithoutComments)) !== null) {
    const values = Array.from(
      loopMatch[2].matchAll(/(['"])(.*?)\1/g),
      (valueMatch) => valueMatch[2],
    );
    loopValues.set(loopMatch[1], values);
  }

  const regex =
    /(?:test\.)?step\s*\(\s*(['"`])([\s\S]*?)\1\s*,/g;

  const steps: string[] = [];

  let match;

  while (
    (match = regex.exec(sourceWithoutComments)) !== null
  ) {

    steps.push(
      match[2]
    );
  }

  return steps.flatMap((step) => {
    const variableMatch = step.match(/\$\{(\w+)\}/);
    const values = variableMatch ? loopValues.get(variableMatch[1]) : undefined;

    if (!variableMatch || !values) {
      return [step];
    }

    return values.map((value) =>
      step.replace(`\${${variableMatch[1]}}`, value),
    );
  });
}

function sourceStepMatchesExecutedStep(
  sourceStep: string,
  executedStep: string
): boolean {
  if (sourceStep === executedStep) {
    return true;
  }

  const parts = sourceStep.split(/\$\{[^}]+\}/g);
  if (parts.length === 1) {
    return false;
  }

  const pattern = parts
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*?');

  return new RegExp(`^${pattern}$`).test(executedStep);
}

// ============================================================
// ERROR FORMAT HELPERS
// ============================================================

function stripAnsi(value: string): string {
  return value.replace(/\u001b\[[0-9;]*m/g, '');
}

function formatErrorDetails(error: any): string {
  if (!error) {
    return '';
  }

  const message =
    typeof error.message === 'string'
      ? stripAnsi(error.message)
      : '';

  const stack =
    typeof error.stack === 'string'
      ? stripAnsi(error.stack)
      : '';

  const snippet =
    typeof error.snippet === 'string'
      ? stripAnsi(error.snippet)
      : '';

  const location =
    error.location
      ? `Location: ${error.location.file || 'unknown'}:${error.location.line || '?'}:${error.location.column || '?'}`
      : '';

  const parts = [
    message,
    location,
    snippet,
    stack && stack !== message ? stack : '',
  ].filter(Boolean);

  return parts.join('\n\n');
}

// ============================================================
// STEP DATA
// ============================================================

interface StepData {
  testCase: string;
  step: string;
  status: string;
  duration: number | string;
  failureDetails: string;
}

interface FailureHistoryRecord {
  generatedAt: string;
  status: string;
  testCase: string;
  step: string;
  failureDetails: string;
  aiInsight: string;
}

function loadFailureHistoryInsights(
  moduleFolder: string
): Map<string, string> {
  const historyPath = path.join(moduleFolder, 'failure-history.json');
  const insights = new Map<string, string>();

  if (!fs.existsSync(historyPath)) {
    return insights;
  }

  try {
    const stored = JSON.parse(fs.readFileSync(historyPath, 'utf-8'));

    if (Array.isArray(stored)) {
      for (const record of stored as FailureHistoryRecord[]) {
        if (record.testCase && record.step && record.aiInsight) {
          insights.set(`${record.testCase}|||${record.step}`, record.aiInsight);
        }
      }
    }
  } catch {
    console.warn(`Unable to read failure history: ${historyPath}`);
  }

  return insights;
}

// ============================================================
// EXTRACT STEP DATA
// ============================================================

function extractStepData(
  data: any
): Map<string, StepData> {

  const map =
    new Map<string, StepData>();

  for (
    const suite of data.suites || []
  ) {

    for (
      const spec of suite.specs || []
    ) {

      const test =
        spec.tests?.[0];

      if (!test) {
        continue;
      }

      const result =
        test.results?.[0];

      if (!result) {
        continue;
      }

      const testCaseName =
        spec.title;

      const fileName =
        spec.file ||
        suite.file;

      const allSteps =
        getStepsFromSource(
          data,
          fileName
        );

      const executedSteps =
        result.steps || [];

      const failureDetails =
        (result.errors || [])
          .map(
            (error: any) =>
              formatErrorDetails(error)
          )
          .filter(Boolean)
          .join('\n\n---\n\n');

      const stepsToReport: string[] = executedSteps.map((step: any) => step.title);
      const executedStepsToReport: Array<any | undefined> = [...executedSteps];

      if (executedSteps.length === 0) {
        stepsToReport.push(...allSteps);
        executedStepsToReport.push(...allSteps.map(() => undefined));
      } else {
        for (const sourceStep of allSteps) {
          const hasExecutedMatch = executedSteps.some((step: any) =>
            sourceStepMatchesExecutedStep(sourceStep, step.title),
          );

          if (!hasExecutedMatch) {
            stepsToReport.push(sourceStep);
            executedStepsToReport.push(undefined);
          }
        }
      }

      const failedStepNames =
        new Set<string>();

      if (
        result.status === 'failed' ||
        result.status === 'timedOut' ||
        result.status === 'unexpected'
      ) {

        for (
          const step of executedSteps
        ) {

          if (
            step?.error != null
          ) {
            failedStepNames.add(
              step.title
            );
          }
        }

        if (
          failedStepNames.size === 0 &&
          executedSteps.length > 0
        ) {
          failedStepNames.add(
            executedSteps[
              executedSteps.length - 1
            ].title
          );
        }
      }

      const failedStepName =
        failedStepNames.size > 0
          ? Array.from(
              failedStepNames
            ).sort(
              (left, right) => {
                const leftIndex =
                  stepsToReport.indexOf(left);
                const rightIndex =
                  stepsToReport.indexOf(right);

                return (
                  (leftIndex === -1 ? Number.MAX_SAFE_INTEGER : leftIndex) -
                  (rightIndex === -1 ? Number.MAX_SAFE_INTEGER : rightIndex)
                );
              }
            )[0] ?? null
          : null;

      for (
        let index = 0;
        index < stepsToReport.length;
        index++
      ) {

        const stepName =
          stepsToReport[index];

        const executedStep =
          executedStepsToReport[index];

        let status =
          'Not Executed';

        let duration:
          number | string = '';

        let stepError = '';

        if (executedStep) {

          duration =
            executedStep.duration || 0;

          if (
            failedStepNames.has(
              stepName
            ) &&
            (
              result.status === 'failed' ||
              result.status === 'timedOut' ||
              result.status === 'unexpected'
            )
          ) {

            status =
              'Failed';

            stepError =
              formatErrorDetails(
                executedStep.error
              ) ||
              failureDetails;

          } else if (
            result.status === 'skipped'
          ) {

            status =
              'Skipped';

          } else {

            status =
              'Passed';
          }

        } else {

          if (
            failedStepName !== null
          ) {

            const failedIndex =
              stepsToReport.indexOf(
                failedStepName
              );

            if (
              failedIndex >= 0 &&
              index > failedIndex &&
              !failedStepNames.has(
                stepName
              )
            ) {

              status =
                'Not Executed';
            }
          }
        }

        const key =
          `${testCaseName}|||${stepName}`;

        map.set(
          key,
          {
            testCase:
              testCaseName,

            step:
              stepName,

            status,

            duration,

            failureDetails:
              stepError,
          }
        );
      }
    }
  }

  return map;
}

function saveFailureHistory(
  moduleFolder: string,
  generatedAt: Date,
  currentMap: Map<string, StepData>,
  aiReport: AIReport | null
): void {
  const historyPath = path.join(moduleFolder, 'failure-history.json');
  let history: FailureHistoryRecord[] = [];

  if (fs.existsSync(historyPath)) {
    try {
      const stored = JSON.parse(fs.readFileSync(historyPath, 'utf-8'));
      if (Array.isArray(stored)) {
        history = stored;
      }
    } catch {
      console.warn(`Unable to read failure history: ${historyPath}`);
    }
  }

  const records = Array.from(currentMap.values())
    .filter((stepData) => stepData.status === 'Failed')
    .map((stepData) => {
      const insight = aiReport?.stepInsights.find(
        (item) => item.testCase === stepData.testCase && item.step === stepData.step
      );

      return {
        generatedAt: generatedAt.toISOString(),
        status: stepData.status,
        testCase: stepData.testCase,
        step: stepData.step,
        failureDetails: stepData.failureDetails,
        aiInsight: insight?.insight || '',
      };
    });

  fs.writeFileSync(
    historyPath,
    JSON.stringify([...history, ...records], null, 2),
    'utf-8'
  );
}

// ============================================================
// BORDER
// ============================================================

function applyBorder(
  cell: ExcelJS.Cell
): void {

  cell.border = {

    top: {
      style: 'thin',
      color: {
        argb: COLORS.BORDER,
      },
    },

    bottom: {
      style: 'thin',
      color: {
        argb: COLORS.BORDER,
      },
    },

    left: {
      style: 'thin',
      color: {
        argb: COLORS.BORDER,
      },
    },

    right: {
      style: 'thin',
      color: {
        argb: COLORS.BORDER,
      },
    },
  };
}

// ============================================================
// NORMAL CELL
// ============================================================

function formatNormalCell(
  cell: ExcelJS.Cell,
  alternate = false
): void {

  if (alternate) {

    cell.fill = {

      type: 'pattern',

      pattern: 'solid',

      fgColor: {
        argb:
          COLORS.ALTERNATE_ROW,
      },
    };
  }

  cell.alignment = {

    vertical: 'top',

    wrapText: true,
  };

  applyBorder(
    cell
  );
}

// ============================================================
// HEADER CELL
// ============================================================

function formatHeaderCell(
  cell: ExcelJS.Cell
): void {

  cell.fill = {

    type: 'pattern',

    pattern: 'solid',

    fgColor: {
      argb:
        COLORS.HEADER,
    },
  };

  cell.font = {

    bold: true,

    color: {
      argb:
        COLORS.WHITE,
    },

    size: 11,
  };

  cell.alignment = {

    horizontal: 'center',

    vertical: 'middle',

    wrapText: true,
  };

  applyBorder(
    cell
  );
}

// ============================================================
// SECTION HEADER
// ============================================================

function formatSectionHeader(
  sheet: ExcelJS.Worksheet,
  rowNumber: number,
  lastColumn: number,
  color: string
): void {

  const row =
    sheet.getRow(
      rowNumber
    );

  row.height = 26;

  for (
    let column = 1;
    column <= lastColumn;
    column++
  ) {

    const cell =
      row.getCell(
        column
      );

    cell.fill = {

      type: 'pattern',

      pattern: 'solid',

      fgColor: {
        argb:
          color,
      },
    };

    cell.font = {

      bold: true,

      color: {
        argb:
          COLORS.WHITE,
      },

      size: 13,
    };

    cell.alignment = {

      vertical: 'middle',

      wrapText: true,
    };

    applyBorder(
      cell
    );
  }
}

// ============================================================
// STATUS CELL
// ============================================================

function applyStatusCell(
  cell: ExcelJS.Cell,
  status: string
): void {

  const normalized =
    String(status)
      .toLowerCase()
      .trim();

  if (
    normalized === 'passed'
  ) {

    cell.fill = {

      type: 'pattern',

      pattern: 'solid',

      fgColor: {
        argb:
          COLORS.PASSED_FILL,
      },
    };

    cell.font = {

      bold: true,

      color: {
        argb:
          COLORS.PASSED_TEXT,
      },
    };

  } else if (
    normalized === 'failed'
  ) {

    cell.fill = {

      type: 'pattern',

      pattern: 'solid',

      fgColor: {
        argb:
          COLORS.FAILED_FILL,
      },
    };

    cell.font = {

      bold: true,

      color: {
        argb:
          COLORS.FAILED_TEXT,
      },
    };

  } else if (
    normalized === 'skipped'
  ) {

    cell.fill = {

      type: 'pattern',

      pattern: 'solid',

      fgColor: {
        argb:
          COLORS.SKIPPED_FILL,
      },
    };

    cell.font = {

      bold: true,

      color: {
        argb:
          COLORS.SKIPPED_TEXT,
      },
    };

  } else if (
    normalized === 'not executed'
  ) {

    cell.fill = {

      type: 'pattern',

      pattern: 'solid',

      fgColor: {
        argb:
          COLORS.NOT_EXECUTED_FILL,
      },
    };

    cell.font = {

      italic: true,

      color: {
        argb:
          COLORS.NOT_EXECUTED_TEXT,
      },
    };
  }

  cell.alignment = {

    horizontal: 'center',

    vertical: 'middle',

    wrapText: true,
  };

  applyBorder(
    cell
  );
}

// ============================================================
// LOAD PREVIOUS DATA
// ============================================================

function loadPreviousData(
  previousReport: string | null
): any | null {

  if (!previousReport) {
    return null;
  }

  try {

    return JSON.parse(
      fs.readFileSync(
        previousReport,
        'utf-8'
      )
    );

  } catch {

    console.warn(
      `Unable to read previous report: ${previousReport}`
    );

    return null;
  }
}

// ============================================================
// COMPARISON DATA
// ============================================================

interface ComparisonData {
  testCase: string;
  step: string;
  currentStatus: string;
  previousStatus: string;
  currentDuration: number | string;
  previousDuration: number | string;
  failureDetails: string;
  previousFailureDetails: string;
}

// ============================================================
// BUILD COMPARISON
// ============================================================

function buildComparisons(
  currentData: any,
  previousData: any | null
): ComparisonData[] {

  const currentMap =
    extractStepData(
      currentData
    );

  const previousMap =
    previousData
      ? extractStepData(
          previousData
        )
      : new Map<string, StepData>();

  const keys =
    new Set<string>([
      ...currentMap.keys(),
      ...previousMap.keys(),
    ]);

  const comparisons:
    ComparisonData[] = [];

  for (
    const key of keys
  ) {

    const current =
      currentMap.get(
        key
      );

    const previous =
      previousMap.get(
        key
      );

    comparisons.push({

      testCase:
        current?.testCase ||
        previous?.testCase ||
        '',

      step:
        current?.step ||
        previous?.step ||
        '',

      currentStatus:
        current?.status ||
        'Not Executed',

      previousStatus:
        previous?.status ||
        'No Previous Run',

      currentDuration:
        current?.duration ??
        '',

      previousDuration:
        previous?.duration ??
        '',

      failureDetails:
        current?.failureDetails ||
        '',

      previousFailureDetails:
        previous?.failureDetails ||
        '',
    });
  }

  return comparisons;
}

// ============================================================
// CREATE EXCEL REPORT
// ============================================================

async function createExcelReport(
  data: any,
  outputPath: string,
  moduleName: string,
  todayFolder: string,
  previousReport: string | null,
  previousData: any | null,
  aiReport: AIReport | null
): Promise<void> {

  const workbook =
    new ExcelJS.Workbook();

  const summarySheet =
    workbook.addWorksheet(
      'Summary'
    );

  summarySheet.getColumn(1).width = 30;
  summarySheet.getColumn(2).width = 24;
  summarySheet.getColumn(3).width = 18;
  summarySheet.getColumn(4).width = 38;
  summarySheet.getColumn(5).width = 38;
  summarySheet.getColumn(6).width = 18;
  summarySheet.getColumn(7).width = 32;

  summarySheet.getCell(
    'A1'
  ).value =
    'Test Report';

  summarySheet.mergeCells(
    'A1:D1'
  );

  formatSectionHeader(
    summarySheet,
    1,
    4,
    COLORS.HEADER
  );

  summarySheet.getCell(
    'A1'
  ).font = {

    bold: true,

    size: 18,

    color: {
      argb:
        COLORS.WHITE,
    },
  };

  summarySheet.getCell(
    'A1'
  ).alignment = {

    horizontal: 'center',

    vertical: 'middle',
  };

  summarySheet.getRow(1).height = 32;

  summarySheet.getCell(
    'A3'
  ).value =
    'Module';

  summarySheet.getCell(
    'B3'
  ).value =
    moduleName;

  formatNormalCell(
    summarySheet.getCell(
      'A3'
    )
  );

  formatNormalCell(
    summarySheet.getCell(
      'B3'
    )
  );

  summarySheet.getCell(
    'A3'
  ).font = {
    bold: true,
  };

  summarySheet.getCell(
    'A4'
  ).value =
    'Report Generated';

  summarySheet.getCell(
    'B4'
  ).value =
    new Date().toLocaleString();

  formatNormalCell(
    summarySheet.getCell(
      'A4'
    )
  );

  formatNormalCell(
    summarySheet.getCell(
      'B4'
    )
  );

  summarySheet.getCell(
    'A4'
  ).font = {
    bold: true,
  };

  const statisticsHeaders = [
    'Total Steps',
    'Passed',
    'Failed',
    'Not Executed',
    'Skipped',
    'Pass Rate',
  ];

  statisticsHeaders.forEach(
    (header, index) => {

      const cell =
        summarySheet.getCell(
          6,
          index + 1
        );

      cell.value =
        header;

      formatHeaderCell(
        cell
      );
    }
  );

  summarySheet.getRow(6).height = 28;

  const currentMap =
    extractStepData(
      data
    );

  let totalSteps = 0;
  let passedSteps = 0;
  let failedSteps = 0;
  let notExecutedSteps = 0;
  let skippedSteps = 0;

  const failedTestCases: {
    testCase: string;
    step: string;
    duration: string;
    failure: string;
  }[] = [];

  for (
    const [, stepData] of currentMap
  ) {

    totalSteps++;

    switch (
      stepData.status
    ) {

      case 'Passed':

        passedSteps++;

        break;

      case 'Failed':

        failedSteps++;

        failedTestCases.push({

          testCase:
            stepData.testCase,

          step:
            stepData.step,

          duration:
            formatDuration(
              stepData.duration
            ),

          failure:
            stepData.failureDetails ||
            'Failure details not available.',
        });

        break;

      case 'Not Executed':

        notExecutedSteps++;

        break;

      case 'Skipped':

        skippedSteps++;

        break;
    }
  }

  const passRate =
    totalSteps > 0
      ? `${(
          passedSteps /
          totalSteps *
          100
        ).toFixed(1)}%`
      : '0.0%';

  const statisticsValues = [
    totalSteps,
    passedSteps,
    failedSteps,
    notExecutedSteps,
    skippedSteps,
    passRate,
  ];

  statisticsValues.forEach(
    (value, index) => {

      const cell =
        summarySheet.getCell(
          7,
          index + 1
        );

      cell.value =
        value;

      formatNormalCell(
        cell
      );

      cell.alignment = {

        horizontal: 'center',

        vertical: 'middle',

        wrapText: true,
      };
    }
  );

  applyStatusCell(
    summarySheet.getCell(
      'B7'
    ),
    'Passed'
  );

  applyStatusCell(
    summarySheet.getCell(
      'C7'
    ),
    'Failed'
  );

  applyStatusCell(
    summarySheet.getCell(
      'D7'
    ),
    'Not Executed'
  );

  applyStatusCell(
    summarySheet.getCell(
      'E7'
    ),
    'Skipped'
  );

  summarySheet.getRow(7).height = 26;

  summarySheet.getCell(
    'A9'
  ).value =
    'Failed Test Steps';

  summarySheet.mergeCells(
    'A9:E9'
  );

  formatSectionHeader(
    summarySheet,
    9,
    5,
    COLORS.FAILED_HEADER
  );

  const failedHeaders = [
    'Test Case',
    'Failed Step',
    'Duration',
    'Failure Details',
    'AI Insight',
  ];

  failedHeaders.forEach(
    (header, index) => {

      const cell =
        summarySheet.getCell(
          10,
          index + 1
        );

      cell.value =
        header;

      formatHeaderCell(
        cell
      );
    }
  );

  summarySheet.getRow(10).height = 28;

  const comparisonMap =
    new Map<string, ComparisonData>();

  for (
    const comparison of buildComparisons(
      data,
      previousData
    )
  ) {
    comparisonMap.set(
      `${comparison.testCase}|||${comparison.step}`,
      comparison
    );
  }

  const getAIInsight = (
    testCase: string,
    step: string,
    status?: string
  ): string => {
    const comparison =
      comparisonMap.get(
        `${testCase}|||${step}`
      );

    if (status === 'Skipped') {
      return '';
    }

    if (status === 'Passed') {
      if (
        comparison &&
        comparison.previousStatus !== 'No Previous Run' &&
        comparison.previousStatus !== 'Not Executed' &&
        comparison.previousStatus !== 'Skipped' &&
        comparison.previousStatus === 'Failed'
      ) {
        return 'Previous issue resolved: this step previously failed but is now passing successfully.';
      }

      return '';
    }

    if (!aiReport) {
      return 'AI analysis not available';
    }

    const insight = aiReport.stepInsights.find(
      (item) => item.testCase === testCase && item.step === step
    );

    if (insight?.insight) {
      return insight.insight;
    }

    return 'AI analysis not available';
  };

  const formatAIInsightCell = (
    insightText: string
  ): ExcelJS.RichText[] => {
    const lines =
      (insightText || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

    const richText: ExcelJS.RichText[] = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const match = /^([^:]+):\s*(.*)$/.exec(line);

      if (!match) {
        if (/Previous issue resolved/i.test(line)) {
          richText.push({
            text: line,
            font: { bold: true, color: { argb: COLORS.PASSED_TEXT } },
          });
        } else {
          richText.push({
            text: line,
            font: { bold: false, color: { argb: COLORS.BLACK } },
          });
        }
        if (i < lines.length - 1) {
          richText.push({ text: '\n', font: { bold: false } });
        }
        continue;
      }

      const label = `${match[1]}:`;
      const value = match[2] || '';

      if (/Previous issue resolved/i.test(label)) {
        richText.push({
          text: `${label} `,
          font: { bold: true, color: { argb: COLORS.PASSED_TEXT } },
        });
      } else {
        richText.push({
          text: `${label} `,
          font: { bold: true, color: { argb: COLORS.BLACK } },
        });
      }

      if (/Previous issue resolved/i.test(value)) {
        richText.push({
          text: value,
          font: { bold: true, color: { argb: COLORS.PASSED_TEXT } },
        });
      } else if (/Failed in previous run|Did not fail in previous run/i.test(value)) {
        const parts = value.split(/(Failed in previous run|Did not fail in previous run)/i);
        for (const part of parts) {
          if (!part) {
            continue;
          }
          if (/^(Failed in previous run|Did not fail in previous run)$/i.test(part)) {
            richText.push({
              text: part,
              font: { bold: true, color: { argb: COLORS.FAILED_TEXT } },
            });
          } else {
            richText.push({
              text: part,
              font: { bold: false, color: { argb: COLORS.BLACK } },
            });
          }
        }
      } else {
        richText.push({
          text: value,
          font: { bold: false, color: { argb: COLORS.BLACK } },
        });
      }

      if (i < lines.length - 1) {
        richText.push({ text: '\n', font: { bold: false } });
      }
    }

    return richText;
  };

  if (
    failedTestCases.length > 0
  ) {

    failedTestCases.forEach(
      (failure, index) => {

        const rowNumber =
          11 + index;

        const insightText =
          getAIInsight(
            failure.testCase,
            failure.step
          );

        const values = [
          failure.testCase,
          failure.step,
          failure.duration,
          failure.failure,
          insightText,
        ];

        values.forEach(
          (value, columnIndex) => {

            const cell =
              summarySheet.getCell(
                rowNumber,
                columnIndex + 1
              );

            cell.value =
              value;

            cell.fill = {

              type: 'pattern',

              pattern: 'solid',

              fgColor: {
                argb:
                  COLORS.ALTERNATE_ROW,
              },
            };

            cell.alignment = {

              vertical: 'top',

              wrapText: true,
              horizontal: 'left',
            };

            applyBorder(
              cell
            );
          }
        );

        const insightCell =
          summarySheet.getCell(
            rowNumber,
            5
          );

        insightCell.value = {
          richText: formatAIInsightCell(insightText),
        } as any;

        insightCell.alignment = {
          vertical: 'top',
          horizontal: 'left',
          wrapText: true,
        };

        summarySheet.getCell(
          rowNumber,
          2
        ).font = {

          color: {
            argb:
              COLORS.FAILED_TEXT,
          },

          bold: true,
        };

        summarySheet.getRow(
          rowNumber
        ).height = 180;
      }
    );

  } else {

    const row =
      summarySheet.getCell(
        11,
        1
      );

    row.value =
      'No failed test steps';

    row.font = {

      bold: true,

      color: {
        argb:
          COLORS.PASSED_TEXT,
      },
    };

    row.fill = {

      type: 'pattern',

      pattern: 'solid',

      fgColor: {
        argb:
          COLORS.PASSED_FILL,
      },
    };

    row.alignment = {

      vertical: 'middle',

      wrapText: true,
    };

    applyBorder(
      row
    );

    for (
      let column = 2;
      column <= 4;
      column++
    ) {

      formatNormalCell(
        summarySheet.getCell(
          11,
          column
        )
      );
    }
  }

  const failedEndRow =
    Math.max(
      11,
      10 +
        failedTestCases.length
    );

  const aiTitleRow =
    failedEndRow + 2;

  summarySheet.getCell(
    aiTitleRow,
    1
  ).value =
    'AI Analysis';

  summarySheet.mergeCells(
    `A${aiTitleRow}:B${aiTitleRow}`
  );

  summarySheet.getRow(
    aiTitleRow
  ).height = 40;

  const aiHeaderCell =
    summarySheet.getCell(
      aiTitleRow,
      1
    );

  aiHeaderCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: {
      argb: COLORS.SECTION_BLUE,
    },
  };

  aiHeaderCell.font = {
    bold: true,
    color: {
      argb: COLORS.WHITE,
    },
    size: 13,
  };

  aiHeaderCell.alignment = {
    vertical: 'middle',
    wrapText: true,
  };

  applyBorder(aiHeaderCell);

  const aiHeaderSecondCell =
    summarySheet.getCell(
      aiTitleRow,
      2
    );

  aiHeaderSecondCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: {
      argb: COLORS.SECTION_BLUE,
    },
  };

  aiHeaderSecondCell.font = {
    bold: true,
    color: {
      argb: COLORS.WHITE,
    },
    size: 13,
  };

  aiHeaderSecondCell.alignment = {
    vertical: 'middle',
    wrapText: true,
  };

  applyBorder(aiHeaderSecondCell);

  summarySheet.getColumn(1).width = 28;
  summarySheet.getColumn(2).width = 40;

  const aiRows = [
    [
      'Overall Insight',
      aiReport?.overallInsight ||
        'AI analysis not available',
    ],
    [
      'New Failures',
      aiReport
        ? aiReport.newFailures.length
          ? aiReport.newFailures.join('\n')
          : 'None'
        : 'AI analysis not available',
    ],
    [
      'Fixed Failures',
      aiReport
        ? aiReport.fixedFailures.length
          ? aiReport.fixedFailures.join('\n')
          : 'None'
        : 'AI analysis not available',
    ],
    [
      'Flakey Tests',
      aiReport
        ? aiReport.flakyTests?.length
          ? aiReport.flakyTests
              .map(
                (item) =>
                  `${item.testCase} - ${item.step}\nReason: ${item.reason}`
              )
              .join('\n\n')
          : 'None'
        : 'AI analysis not available',
    ],
    [
      'Performance Changes',
      aiReport
        ? aiReport.performanceChanges.length
          ? aiReport.performanceChanges.join('\n')
          : 'None'
        : 'AI analysis not available',
    ],
    [
      'Recommendations',
      aiReport
        ? aiReport.recommendations.length
          ? aiReport.recommendations.join('\n')
          : 'None'
        : 'AI analysis not available',
    ],
  ];

  aiRows.forEach(
    ([label, value], index) => {

      const rowNumber =
        aiTitleRow +
        1 +
        index;

      const labelCell =
        summarySheet.getCell(
          rowNumber,
          1
        );

      const valueCell =
        summarySheet.getCell(
          rowNumber,
          2
        );

      labelCell.value =
        label;

      valueCell.value =
        value;

      formatNormalCell(
        labelCell
      );

      formatNormalCell(
        valueCell
      );

      labelCell.font = {
        bold: true,
      };

      summarySheet.getRow(
        rowNumber
      ).height = 90;
    }
  );

  const testsSheet =
    workbook.addWorksheet(
      'Test Results'
    );

  const testColumns = [
    {
      header: 'Test Case',
      width: 32,
    },
    {
      header: 'Step',
      width: 42,
    },
    {
      header: 'Status',
      width: 16,
    },
    {
      header: 'Duration',
      width: 14,
    },
    {
      header: 'Failure Details',
      width: 46,
    },
    {
      header: 'AI Insight',
      width: 55,
    },
  ];

  testColumns.forEach(
    (column, index) => {

      testsSheet.getColumn(
        index + 1
      ).width =
        column.width;

      const cell =
        testsSheet.getCell(
          1,
          index + 1
        );

      cell.value =
        column.header;

      formatHeaderCell(
        cell
      );
    }
  );

  testsSheet.getRow(1).height = 28;

  let testRowIndex = 0;

  for (
    const [, stepData] of currentMap
  ) {

    testRowIndex++;

    const aiInsightText =
      getAIInsight(
        stepData.testCase,
        stepData.step,
        stepData.status
      );

    const values = [
      stepData.testCase,
      stepData.step,
      stepData.status,
      formatDuration(
        stepData.duration
      ),
      stepData.failureDetails,
      aiInsightText,
    ];

    values.forEach(
      (value, columnIndex) => {

        const cell =
          testsSheet.getCell(
            testRowIndex + 1,
            columnIndex + 1
          );

        cell.value =
          value;

        formatNormalCell(
          cell,
          testRowIndex % 2 === 0
        );
      }
    );

    const aiInsightCell =
      testsSheet.getCell(
        testRowIndex + 1,
        6
      );

    aiInsightCell.value = {
      richText: formatAIInsightCell(aiInsightText),
    } as any;

    aiInsightCell.alignment = {
      vertical: 'top',
      horizontal: 'left',
      wrapText: true,
    };

    applyStatusCell(
      testsSheet.getCell(
        testRowIndex + 1,
        3
      ),
      stepData.status
    );

    if (
      stepData.failureDetails
    ) {

      testsSheet.getCell(
        testRowIndex + 1,
        5
      ).font = {

        color: {
          argb:
            COLORS.FAILED_TEXT,
        },
      };

      testsSheet.getRow(
        testRowIndex + 1
      ).height = 56;

    } else {

      testsSheet.getRow(
        testRowIndex + 1
      ).height = 24;
    }
  }

  testsSheet.views = [
    {
      state: 'frozen',
      ySplit: 1,
    },
  ];

  testsSheet.autoFilter = {
    from: 'A1',
    to: 'F1',
  };

  const comparisonSheet =
    workbook.addWorksheet(
      'Comparison'
    );

  comparisonSheet.getColumn(1).width = 32;
  comparisonSheet.getColumn(2).width = 42;
  comparisonSheet.getColumn(3).width = 18;
  comparisonSheet.getColumn(4).width = 18;
  comparisonSheet.getColumn(5).width = 20;
  comparisonSheet.getColumn(6).width = 20;

  comparisonSheet.getCell(
    'A1'
  ).value =
    'Report Comparison';

  comparisonSheet.mergeCells(
    'A1:F1'
  );

  formatSectionHeader(
    comparisonSheet,
    1,
    6,
    COLORS.HEADER
  );

  comparisonSheet.getCell(
    'A1'
  ).font = {

    bold: true,

    size: 16,

    color: {
      argb:
        COLORS.WHITE,
    },
  };

  comparisonSheet.getCell(
    'A1'
  ).alignment = {

    horizontal: 'center',

    vertical: 'middle',
  };

  comparisonSheet.getRow(1).height = 26;

  comparisonSheet.getCell(
    'A3'
  ).value =
    'Module';

  comparisonSheet.getCell(
    'B3'
  ).value =
    moduleName;

  formatNormalCell(
    comparisonSheet.getCell(
      'A3'
    )
  );

  formatNormalCell(
    comparisonSheet.getCell(
      'B3'
    )
  );

  comparisonSheet.getCell(
    'A3'
  ).font = {
    bold: true,
  };

  comparisonSheet.getCell(
    'A4'
  ).value =
    'Current Report';

  comparisonSheet.getCell(
    'B4'
  ).value =
    outputPath;

  formatNormalCell(
    comparisonSheet.getCell(
      'A4'
    )
  );

  formatNormalCell(
    comparisonSheet.getCell(
      'B4'
    )
  );

  comparisonSheet.getCell(
    'A4'
  ).font = {
    bold: true,
  };

  comparisonSheet.getCell(
    'A5'
  ).value =
    'Compared With';

  comparisonSheet.getCell(
    'B5'
  ).value =
    previousReport ||
    'No previous report available';

  formatNormalCell(
    comparisonSheet.getCell(
      'A5'
    )
  );

  formatNormalCell(
    comparisonSheet.getCell(
      'B5'
    )
  );

  comparisonSheet.getCell(
    'A5'
  ).font = {
    bold: true,
  };

  comparisonSheet.getCell(
    'A6'
  ).value =
    'AI Comparison';

  comparisonSheet.getCell(
    'B6'
  ).value =
    previousReport
      ? (aiReport ? 'Completed' : 'AI analysis not available')
      : (aiReport ? 'Current-run AI analysis only' : 'AI analysis not available');

  formatNormalCell(
    comparisonSheet.getCell(
      'A6'
    )
  );

  formatNormalCell(
    comparisonSheet.getCell(
      'B6'
    )
  );

  comparisonSheet.getCell(
    'A6'
  ).font = {
    bold: true,
  };

  const comparisonHeaders = [
    'Test Case',
    'Step',
    'Current Status',
    'Previous Status',
    'Current Duration',
    'Previous Duration',
  ];

  comparisonHeaders.forEach(
    (header, index) => {

      const cell =
        comparisonSheet.getCell(
          8,
          index + 1
        );

      cell.value =
        header;

      formatHeaderCell(
        cell
      );
    }
  );

  comparisonSheet.getRow(8).height = 28;

  const comparisons =
    buildComparisons(
      data,
      previousData
    );

  comparisons.forEach(
    (comparison, index) => {

      const rowNumber =
        9 + index;

      const values = [
        comparison.testCase,
        comparison.step,
        comparison.currentStatus,
        comparison.previousStatus,
        formatDuration(
          comparison.currentDuration
        ),
        formatDuration(
          comparison.previousDuration
        ),
      ];

      values.forEach(
        (value, columnIndex) => {

          const cell =
            comparisonSheet.getCell(
              rowNumber,
              columnIndex + 1
            );

          cell.value =
            value;

          formatNormalCell(
            cell,
            index % 2 === 1
          );
        }
      );

      applyStatusCell(
        comparisonSheet.getCell(
          rowNumber,
          3
        ),
        comparison.currentStatus
      );

      if (
        comparison.previousStatus !==
        'No Previous Run'
      ) {

        applyStatusCell(
          comparisonSheet.getCell(
            rowNumber,
            4
          ),
          comparison.previousStatus
        );
      }

      comparisonSheet.getRow(
        rowNumber
      ).height = 24;
    }
  );

  comparisonSheet.views = [
    {
      state: 'frozen',
      ySplit: 8,
    },
  ];

  comparisonSheet.autoFilter = {
    from: 'A8',
    to: 'F8',
  };

  await workbook.xlsx.writeFile(
    outputPath
  );
}

// ============================================================
// MAIN
// ============================================================

async function main(): Promise<void> {

  if (
    !fs.existsSync(
      INPUT_JSON
    )
  ) {

    throw new Error(
      `results.json not found: ${INPUT_JSON}`
    );
  }

  const data =
    JSON.parse(
      fs.readFileSync(
        INPUT_JSON,
        'utf-8'
      )
    );

  const now =
    new Date();

  const dateFolder =
    getDateFolder(
      now
    );

  const timestamp =
    getTimestampString(
      now
    );

  const moduleName =
    getModuleName(
      data
    );

  const moduleFolder =
    path.join(
      REPORTS_ROOT,
      moduleName
    );

  const datePath =
    path.join(
      moduleFolder,
      dateFolder
    );

  fs.mkdirSync(
    datePath,
    {
      recursive: true,
    }
  );

  const artifactsFolder = path.join(
    datePath,
    'artifacts'
  );

  fs.mkdirSync(
    artifactsFolder,
    {
      recursive: true,
    }
  );

  const logsFolder = path.join(
    datePath,
    'logs'
  );

  fs.mkdirSync(
    logsFolder,
    {
      recursive: true,
    }
  );

  const reportLogPath = path.join(
    logsFolder,
    'automation.log'
  );

  if (!fs.existsSync(reportLogPath)) {
    fs.writeFileSync(reportLogPath, '', 'utf-8');
  }
  const reportLogger = createReportLogger(reportLogPath);

  const jsonOutput =
    path.join(
      artifactsFolder,
      `results_${timestamp}.json`
    );

  fs.copyFileSync(
    INPUT_JSON,
    jsonOutput
  );

  const previousReport =
    findPreviousReport(
      moduleName,
      dateFolder,
      jsonOutput
    );

  const previousData =
    loadPreviousData(
      previousReport
    );

  const previousFailureInsights =
    loadFailureHistoryInsights(
      previousReport
        ? path.dirname(previousReport)
        : ''
    );

  let aiReport:
    AIReport | null = null;

  const historicalStepStatuses =
    getHistoricalStepStatuses(
      moduleName,
      dateFolder
    );

  reportLogger.info('');

  reportLogger.info(
    'Running Gemini AI analysis...'
  );

  try {

    const comparisons =
      buildComparisons(
        data,
        previousData
      );

    aiReport =
      await generateAIReport(
        comparisons.map(
          (comparison) => ({
            ...comparison,
            historicalStatuses:
              historicalStepStatuses.get(
                `${comparison.testCase}|||${comparison.step}`
              ) || [],
            previousFailureDetails:
              comparison.previousFailureDetails,
          })
        ) as StepComparison[]
      );

    reportLogger.info(
      'Gemini AI analysis completed.'
    );

  } catch (error) {

    reportLogger.error(
      'Gemini AI analysis failed.'
    );

    reportLogger.error(
      error
    );

    reportLogger.info(
      'Excel report will still be generated.'
    );
  }

  saveFailureHistory(
    artifactsFolder,
    now,
    extractStepData(data),
    aiReport
  );

  // ----------------------------------------------------------
  // Generate HTML
  // ----------------------------------------------------------

  const htmlOutput =
    path.join(
      datePath,
      `Test-Report_${timestamp}.html`
    );

  createHtmlReport(
    extractStepData(data),
    previousData ? extractStepData(previousData) : new Map(),
    htmlOutput,
    moduleName,
    previousReport,
    aiReport,
    previousFailureInsights,
    historicalStepStatuses,
    getTestDuration(data),
  );

  const currentStepData = extractStepData(data);
  const previousStepData = previousData
    ? extractStepData(previousData)
    : new Map();

  const failedSteps = Array.from(currentStepData.values())
    .filter((step) => step.status === 'Failed')
    .map((step) => `${step.testCase} - ${step.step}`);

  const newFailedSteps = Array.from(currentStepData.entries())
    .filter(([key, step]) =>
      step.status === 'Failed' && previousStepData.get(key)?.status !== 'Failed'
    )
    .map(([, step]) => `${step.testCase} > ${step.step}`);

  const newFailureDetails = Array.from(currentStepData.entries())
    .filter(([key, step]) =>
      step.status === 'Failed' && previousStepData.get(key)?.status !== 'Failed'
    )
    .map(([key, step]) => {
      const insight = aiReport?.stepInsights.find(
        (item) => item.testCase === step.testCase && item.step === step.step
      )?.insight || '';

      return {
        testId: Array.from(currentStepData.keys()).indexOf(key) + 1,
        testCase: step.testCase,
        step: step.step,
        duration: formatDuration(step.duration),
        previousStatus: previousStepData.get(key)?.status || 'No Previous Run',
        currentFailure:
          getInsightSection(insight, 'Current Failure', ['Likely Cause', 'Recommendation', 'Risk']) ||
          'AI analysis not available',
        risk: getInsightSection(insight, 'Risk', []) || 'Risk unavailable.',
        flakyReason: aiReport?.flakyTests.find(
          (item) => item.testCase === step.testCase && item.step === step.step
        )?.reason || '',
      };
    });

  fs.writeFileSync(
    path.join(artifactsFolder, `report-summary_${timestamp}.json`),
    JSON.stringify(
      {
        generatedAt: now.toISOString(),
        reportPath: htmlOutput,
        failedTestCases: failedSteps,
        newFailures: aiReport?.newFailures?.length
          ? aiReport.newFailures
          : newFailedSteps,
        newFailureDetails,
        flakyFailures: aiReport?.flakyTests || [],
      },
      null,
      2
    ),
    'utf-8'
  );

  reportLogger.info('');

  reportLogger.info(
    '============================================'
  );

  reportLogger.info(
    'TEST REPORT GENERATED'
  );

  reportLogger.info(
    '============================================'
  );

  reportLogger.info(
    `Module: ${moduleName}`
  );

  reportLogger.info(
    `Date: ${dateFolder}`
  );

  reportLogger.info(
    `Timestamp: ${timestamp}`
  );

  reportLogger.info('');

  reportLogger.info(
    `JSON: ${jsonOutput}`
  );

  reportLogger.info(
    `HTML: ${htmlOutput}`
  );

  reportLogger.info(
    `Log file: ${reportLogPath}`
  );

  reportLogger.info('');

  if (
    previousReport
  ) {

    reportLogger.info(
      'Compared With:'
    );

    reportLogger.info(
      previousReport
    );

  } else {

    reportLogger.info(
      'No previous report available.'
    );
  }

  reportLogger.info('');

  reportLogger.info(
    aiReport
      ? 'AI analysis: COMPLETED'
      : 'AI analysis: NOT AVAILABLE'
  );

  reportLogger.info('');

  reportLogger.info(
    '============================================'
  );

  reportLogger.info('');
}

// ============================================================
// RUN
// ============================================================

main().catch(
  (error) => {
    const fallbackLogPath = path.resolve(
      REPORTS_ROOT,
      'report-generation-error.log'
    );

    try {
      fs.appendFileSync(
        fallbackLogPath,
        `[${new Date().toISOString()}] ERROR Report generation failed:\n${String(error)}\n`,
        'utf-8'
      );
    } catch {
      // ignore
    }

    console.error(
      'Report generation failed:'
    );

    console.error(
      error
    );

    process.exit(1);
  }
);