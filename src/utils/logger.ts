import * as fs from 'fs';
import * as path from 'path';

const formatValue = (value: unknown): string => {
  if (value instanceof Error) {
    return value.stack || value.message;
  }

  if (typeof value === 'string') {
    return value;
  }

  if (value === null || value === undefined) {
    return String(value);
  }

  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
};

const getCurrentDateFolder = (): string => {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

const getRunLogPath = (): string => {
  const envName = (process.env.TEST_ENV || 'Stage').toLowerCase();
  const dateFolder = getCurrentDateFolder();
  const logsFolder = path.resolve('reports', envName, 'reportsHub', dateFolder, 'logs');
  fs.mkdirSync(logsFolder, { recursive: true });
  return path.join(logsFolder, 'automation.log');
};

const writeLog = (level: 'INFO' | 'WARN' | 'ERROR', ...args: unknown[]) => {
  const timestamp = new Date().toISOString();
  const message = args.map(formatValue).join(' ');
  const logLine = `[${timestamp}] ${level} ${message}\n`;
  const logPath = getRunLogPath();

  fs.appendFileSync(logPath, logLine, 'utf-8');

  switch (level) {
    case 'WARN':
      console.warn(logLine.trimEnd());
      break;
    case 'ERROR':
      console.error(logLine.trimEnd());
      break;
    default:
      console.log(logLine.trimEnd());
  }
};

export const logger = {
  info: (...args: unknown[]) => writeLog('INFO', ...args),
  warn: (...args: unknown[]) => writeLog('WARN', ...args),
  error: (...args: unknown[]) => writeLog('ERROR', ...args),
};
