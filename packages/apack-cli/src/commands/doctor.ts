// `apack doctor`: the installed app as it is on this Mac — its bundle, its data directory, whether it runs — or its log.
// It launches and changes nothing.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { parseArgs } from 'node:util';
import { resolveAppEnvironment, appDataDirFor, type AppChannel } from '@apackdev/sdk/env';
import { findRunningApp } from '@apackdev/host/database';
import { inspectApiRuntime } from '@apackdev/host/transport/tool-client';
import { runtimeFilePath } from '@apackdev/host/transport/tool-socket';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { parseAppChannel } from '../utils';
import { PRODUCT_NAMES } from '../app/channels';
import { validateAppBundle } from '../app/installed-app';

const USAGE = 'Usage: apack doctor [--channel production|beta|preview] [--json | --logs [--follow] [--lines <count>]]';

const HELP = `
${USAGE}

Check the installed app: its bundle, its data directory, and its API when it is running. Nothing is
launched or changed.

Options:
  --channel <name>    production (default), beta, preview
  --json              Print the checks as one JSON object
  --logs              Print the end of the app's log instead
  -f, --follow        Keep printing the log as it grows
  -n, --lines <count> How much of the log to print first (100)
`.trim();

function socketReachable(socketPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(socketPath);
    const finish = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(2_000, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

/** Read-only diagnostics. Tests supply temporary installation and data paths. */
export async function inspectApp(
  channel: AppChannel,
  options: {
    applications?: string;
    dataDir?: string;
    probeSocket?: (socket: string) => Promise<boolean>;
    json?: boolean;
  } = {},
): Promise<void> {
  const product = PRODUCT_NAMES[channel];
  const bundle = path.join(options.applications ?? '/Applications', `${product}.app`);
  const context = resolveAppEnvironment({ env: channel, userDataDir: options.dataDir ?? appDataDirFor(channel) });
  const checks: { label: string; ok: boolean; message: string }[] = [];
  const check = async (label: string, run: () => string | Promise<string>) => {
    try {
      checks.push({ label, ok: true, message: await run() });
    } catch (error) {
      checks.push({ label, ok: false, message: errorMessage(error) });
    }
  };

  let version: string | undefined;
  await check('Installation', () => {
    if (!fs.existsSync(bundle)) throw new Error(`${product} is not installed at ${bundle}`);
    version = validateAppBundle(bundle, channel);
    return `${version} — ${bundle}`;
  });
  await check('Data directory', () => {
    if (!fs.existsSync(context.userDataDir)) return `${context.userDataDir} (not created yet)`;
    if (!fs.statSync(context.userDataDir).isDirectory()) throw new Error(`Not a directory: ${context.userDataDir}`);
    fs.accessSync(context.userDataDir, fs.constants.R_OK | fs.constants.W_OK | fs.constants.X_OK);
    return context.userDataDir;
  });
  const running = findRunningApp(context);
  await check('Runtime', async () => {
    const runtime = inspectApiRuntime(context.appDir);
    if (runtime.status === 'live') {
      const { pid, socket } = runtime.record;
      if (socket !== undefined) {
        if (!(await (options.probeSocket ?? socketReachable)(socket))) {
          throw new Error(`API tool socket ${socket} is unreachable`);
        }
        return `API tool socket reachable at ${socket} (pid ${pid})`;
      }
      return `API running (pid ${pid}; no local socket)`;
    }
    if (runtime.status === 'corrupt') {
      throw new Error(`API runtime record (${runtimeFilePath(context.appDir)}) is unreadable`);
    }
    if (!running) return 'app is closed; API check skipped';
    if (runtime.status === 'stale') {
      throw new Error(`${running.why}; stale API runtime record (pid ${runtime.record.pid})`);
    }
    throw new Error(`${running.why}; no live API runtime record`);
  });
  const failures = checks.filter((check) => !check.ok).length;
  if (options.json) {
    const app = { channel, version: version ?? null, path: bundle, dataDir: context.userDataDir, running: running !== null };
    console.log(JSON.stringify({ ...app, healthy: failures === 0, checks }));
  } else {
    console.log(`${product} health check\n`);
    for (const check of checks) console.log(`  ${check.ok ? '✓' : '✗'} ${check.label}: ${check.message}`);
  }
  if (failures) throw new Error(`App health check failed: ${failures} check(s).`);
}

/** What the arguments ask for: the checks, or the end of the log */
export function doctorOptions(args: string[]): { channel: AppChannel; json: boolean; logs?: { lines: string; follow: boolean } } {
  const { channel, args: rest } = parseAppChannel(args);
  const { values, positionals } = parseArgs({
    args: rest,
    options: {
      json: { type: 'boolean', default: false },
      logs: { type: 'boolean', default: false },
      follow: { type: 'boolean', short: 'f' },
      lines: { type: 'string', short: 'n' },
    },
    strict: true,
    allowPositionals: true,
  });
  const { json, logs, follow = false, lines = '100' } = values;
  const forLogs = values.follow !== undefined || values.lines !== undefined;
  if (positionals.length > 0 || (logs && json) || (forLogs && !logs) || !/^\d+$/.test(lines)) throw new Error(USAGE);
  return { channel, json, ...(logs && { logs: { lines, follow } }) };
}

/** Where the installed app of a channel writes its log */
export function appLogFile(channel: AppChannel): string {
  const { appName } = resolveAppEnvironment({ env: channel, userDataDir: appDataDirFor(channel) });
  return path.join(os.homedir(), 'Library', 'Logs', appName, 'main.log');
}

async function printLog(file: string, { lines, follow }: { lines: string; follow: boolean }): Promise<void> {
  if (!follow && !fs.existsSync(file)) throw new Error(`No app log yet: ${file}`);
  // macOS tail follows the name through truncation and rotation, and reads no more than it prints
  const child = spawn('/usr/bin/tail', ['-n', lines, ...(follow ? ['-F'] : []), file], { stdio: 'inherit' });
  // Whoever stops this command stops the reader, and that is how following a log ends
  const stop = (signal: NodeJS.Signals) => void child.kill(signal);
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    await new Promise<void>((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => {
        if (code === 0 || signal === 'SIGINT' || signal === 'SIGTERM') resolve();
        else reject(new Error(`Log reader exited with code ${code}`));
      });
    });
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

export async function doctor(args: string[]): Promise<void> {
  if (args.includes('--help')) {
    console.log(HELP);
    return;
  }
  const { channel, json, logs } = doctorOptions(args);
  if (process.platform !== 'darwin') throw new Error('apack doctor looks at the installed macOS app, so it runs on macOS only.');
  if (logs) await printLog(appLogFile(channel), logs);
  else await inspectApp(channel, { json });
}
