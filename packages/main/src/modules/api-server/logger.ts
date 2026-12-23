import log from 'electron-log/main';
import { app } from 'electron';
import * as path from 'path';
import { appendCappedLine, LOG_FILE_MAX_BYTES } from '@apackdev/host/logs';
import { getAppEnvironment } from '../../app-environment.ts';

// Asking for the context is what decides it, so electron-log is configured from the app's answer rather
// than reaching for its own: this import is the edge that puts the decision before any log write.
const LOGS_DIR = getAppEnvironment().logsDir;

log.transports.file.maxSize = LOG_FILE_MAX_BYTES;
log.transports.file.resolvePathFn = (variables) => path.join(LOGS_DIR, variables.fileName ?? 'main.log');

const originalConsole = {
  log: console.log.bind(console),
  info: console.info.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
  debug: console.debug.bind(console),
};

let mainConsoleCaptureInstalled = false;

export function initializeMainLogCapture(): void {
  if (mainConsoleCaptureInstalled) return;
  mainConsoleCaptureInstalled = true;

  console.log = (...args: unknown[]) => {
    appendStructuredLog('main.jsonl', 'info', args);
    log.info(...args);
    originalConsole.log(...args);
  };
  console.info = (...args: unknown[]) => {
    appendStructuredLog('main.jsonl', 'info', args);
    log.info(...args);
    originalConsole.info(...args);
  };
  console.warn = (...args: unknown[]) => {
    appendStructuredLog('main.jsonl', 'warn', args);
    log.warn(...args);
    originalConsole.warn(...args);
  };
  console.error = (...args: unknown[]) => {
    appendStructuredLog('main.jsonl', 'error', args);
    log.error(...args);
    originalConsole.error(...args);
  };
  console.debug = (...args: unknown[]) => {
    appendStructuredLog('main.jsonl', 'debug', args);
    log.debug(...args);
    originalConsole.debug(...args);
  };
}

export function logInfo(...args: unknown[]): void {
  appendStructuredLog('main.jsonl', 'info', args);
  log.info(...args);
}

export function logError(...args: unknown[]): void {
  appendStructuredLog('main.jsonl', 'error', args);
  log.error(...args);
}

export function logWarn(...args: unknown[]): void {
  appendStructuredLog('main.jsonl', 'warn', args);
  log.warn(...args);
}

function formatRendererArg(arg: unknown): string {
  if (arg instanceof Error) {
    return arg.stack || arg.message;
  }
  if (typeof arg === 'string') {
    return arg;
  }
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

function appendStructuredLog(fileName: string, level: string, args: unknown[]): void {
  appendCappedLine(
    LOGS_DIR,
    fileName,
    JSON.stringify({
      timestamp: new Date().toISOString(),
      startupId: process.env.APACK_STARTUP_ID,
      level,
      message: args.map(formatRendererArg).join(' '),
      args,
    }) + '\n',
  );
}

/** Electron-log's own file, and those the pages' log and the API's events are kept in beside it */
export const logPaths = () => ({
  logPath: log.transports.file.getFile().path,
  rendererLogPath: path.join(LOGS_DIR, 'renderer.log'),
  appEventsLogPath: path.join(LOGS_DIR, 'app-events.log'),
});

export function logRenderer(level: 'debug' | 'info' | 'warn' | 'error', ...args: unknown[]): void {
  const timestamp = new Date().toISOString();
  const message = args.length > 0 ? args.map(formatRendererArg).join(' ') : '';
  appendCappedLine(LOGS_DIR, 'renderer.log', `[${timestamp}] ${level.toUpperCase()}: ${message}\n`);
  appendStructuredLog('renderer.jsonl', level, args);
}

export function logRendererFatal(summary: string, ...args: unknown[]): void {
  logRenderer('error', summary, ...args);
  logError(`[RENDERER] ${summary}`, ...args);
}

/** Begins the log of a run with what runs, and where the rest of what it says is */
export function logStartupBanner(startupId: string): void {
  const { logPath, rendererLogPath, appEventsLogPath } = logPaths();
  logInfo('='.repeat(60));
  logInfo(`apack Started: ${new Date().toISOString()}`);
  logInfo(`Startup ID: ${startupId}`);
  logInfo(`Version: ${app.getVersion()}`);
  logInfo(`Platform: ${process.platform}`);
  logInfo(`Electron: ${process.versions.electron}`);
  logInfo(`Node: ${process.versions.node}`);
  logInfo(`Log files: ${logPath}, ${rendererLogPath}, ${appEventsLogPath}`);
  logInfo('='.repeat(60));
}
