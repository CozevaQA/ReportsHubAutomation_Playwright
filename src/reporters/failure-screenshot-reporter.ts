import type {
  FullConfig,
  FullResult,
  Reporter,
  TestCase,
  TestResult,
} from '@playwright/test/reporter';
import * as fs from 'fs';
import * as path from 'path';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function getDateFolder(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function getTimestamp(date: Date): string {
  return `${getDateFolder(date)}_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}-${String(date.getMilliseconds()).padStart(3, '0')}`;
}

function sanitizeFileName(value: string): string {
  return value.replace(/[^a-z0-9._-]+/gi, '_').replace(/^_+|_+$/g, '');
}

function getModuleName(test: TestCase): string {
  const fileName = path.basename(test.location.file, path.extname(test.location.file));
  return fileName.replace(/\.(spec|test)$/i, '');
}

class FailureScreenshotReporter implements Reporter {
  private reportRoot = path.resolve(process.cwd(), 'reports');
  private clearedScreenshotFolders = new Set<string>();
  private lastScreenshotTimestamp = 0;

  onBegin(_config: FullConfig): void {
    this.reportRoot = path.resolve(process.cwd(), 'reports');
    const environmentFolder = path.join(
      this.reportRoot,
      (process.env.TEST_ENV || 'Stage').toLowerCase(),
    );
    const today = getDateFolder(new Date());

    if (!fs.existsSync(environmentFolder)) {
      return;
    }

    for (const moduleName of fs.readdirSync(environmentFolder)) {
      const screenshotFolder = path.join(environmentFolder, moduleName, today, 'screenshot');
      if (!fs.existsSync(screenshotFolder)) {
        continue;
      }

      for (const fileName of fs.readdirSync(screenshotFolder)) {
        if (fileName.toLowerCase().endsWith('.png')) {
          fs.unlinkSync(path.join(screenshotFolder, fileName));
        }
      }
      this.clearedScreenshotFolders.add(screenshotFolder);
    }
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const screenshotAttachments = result.attachments.filter(
      (attachment) =>
        attachment.name.startsWith('step-screenshot-') &&
        (attachment.path || attachment.body),
    );

    if (screenshotAttachments.length === 0) {
      return;
    }

    const environment = (process.env.TEST_ENV || 'Stage').toLowerCase();
    const screenshotFolder = path.join(
      this.reportRoot,
      environment,
      getModuleName(test),
      getDateFolder(new Date()),
      'screenshot',
    );

    fs.mkdirSync(screenshotFolder, { recursive: true });

    if (!this.clearedScreenshotFolders.has(screenshotFolder)) {
      for (const fileName of fs.readdirSync(screenshotFolder)) {
        if (fileName.toLowerCase().endsWith('.png')) {
          fs.unlinkSync(path.join(screenshotFolder, fileName));
        }
      }
      this.clearedScreenshotFolders.add(screenshotFolder);
    }

    screenshotAttachments.forEach((attachment) => {
      const stepName = sanitizeFileName(
        attachment.name.replace(/^step-screenshot-/, ''),
      ) || 'step';
      const timestampValue = Math.max(Date.now(), this.lastScreenshotTimestamp + 1);
      this.lastScreenshotTimestamp = timestampValue;
      const timestamp = getTimestamp(new Date(timestampValue));
      const outputPath = path.join(
        screenshotFolder,
        `${stepName}--${timestamp}.png`,
      );

      if (attachment.path) {
        fs.copyFileSync(attachment.path, outputPath);
      } else if (attachment.body) {
        fs.writeFileSync(outputPath, attachment.body);
      }
    });
  }

  onEnd(_result: FullResult): void {}
}

export default FailureScreenshotReporter;
