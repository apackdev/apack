// `apack pack dev` on the fixture pack, whole: its build, the app, the frontend server and the watcher, then an edit to
// what a feature declares reaching the app's window. It opens an app window and edits the fixture, which it puts back.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chromium, expect, type Browser } from '@playwright/test';
import { sessionFile } from '@apackdev/host/dev-session';
import { resolveAppEnvironment } from '@apackdev/sdk/env';

const root = path.resolve(import.meta.dirname, '../../..');
const pack = path.join(root, 'tests/packs/external-pack');
const settingsFile = path.join(pack, 'src/features/memos/settings.ts');
const original = fs.readFileSync(settingsFile, 'utf8');
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-pack-dev-acceptance-'));
const output = path.join(root, '.apack/tests/results/pack-dev.log');
fs.mkdirSync(path.dirname(output), { recursive: true });
const log = fs.createWriteStream(output);
const child = spawn(process.execPath, [path.join(root, 'packages/apack-cli/bin/apack.mjs'), 'pack', 'dev', '--host', root], {
  cwd: pack,
  env: { ...process.env, APACK_USER_DATA_DIR: userDataDir },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let text = '';
for (const stream of [child.stdout, child.stderr])
  stream.on('data', (data) => {
    text += String(data);
    log.write(data);
    process.stdout.write(data);
  });
// Register before signalling; even a fast successful exit must be observed.
const closed = once(child, 'close');
// Bounds each build of the fixture on its own
const BUILD_TIMEOUT_MS = 300_000;
async function waitForPhase(marker: string, timeout: number, message: string): Promise<void> {
  await expect
    .poll(
      () => {
        if (child.exitCode !== null || child.signalCode !== null) throw new Error(`pack dev exited early: ${text}`);
        return text.includes(marker);
      },
      // oxlint-disable-next-line apack/clock -- Playwright gives a wait nothing else, and no suite here says how long one may be
      { timeout, message },
    )
    .toBe(true);
}
let browser: Browser | undefined;
try {
  await waitForPhase('dist/ is ', BUILD_TIMEOUT_MS, 'first pack build');
  await waitForPhase('Dev server running at ', 60_000, 'app launch, initial install and frontend server');
  // Printed once the watcher holds its watches
  await waitForPhase('Press Ctrl+C to stop.', 60_000, 'watching for changes');
  const session = JSON.parse(fs.readFileSync(sessionFile(userDataDir), 'utf8'));
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${session.debugPort}`);
  const page = browser
    .contexts()[0]!
    .pages()
    .find((page) => page.url().includes('/renderer/dist/index.development.html'))!;
  expect(page, 'the app renderer is available over its development session').toBeTruthy();
  const runtime = () => page.evaluate(() => (window as any).applicationState?.read()?.data.acceptedPackRuntimes['e2e-fixture']);
  await expect.poll(runtime).toBeTruthy();
  const previous = await runtime();
  const edited = original.replace("default: 'Memos'", "default: 'CLI rebuild memos'");
  expect(edited, "the default of the memo list's title is there to edit").not.toBe(original);
  fs.writeFileSync(settingsFile, edited);
  const installed = path.join(resolveAppEnvironment({ env: 'development', userDataDir }).packsDir, 'e2e-fixture', 'apack.json');
  // Bound complete publication separately from the frontend's 30s acknowledgment.
  await expect
    .poll(
      () => {
        if (child.exitCode !== null || child.signalCode !== null) throw new Error(`pack dev exited during rebuild: ${text}`);
        try {
          return JSON.parse(fs.readFileSync(installed, 'utf8')).features.memos.settings.defaults.listTitle;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
      },
      // oxlint-disable-next-line apack/clock -- Playwright gives a wait nothing else, and no suite here says how long one may be
      { timeout: BUILD_TIMEOUT_MS, message: 'watcher rebuilds and installs the changed declaration' },
    )
    .toBe('CLI rebuild memos');
  await expect
    .poll(
      async () => {
        const current = await runtime();
        return !!current && current !== previous;
      },
      { message: 'installed rebuild accepted by the running frontend' },
    )
    .toBe(true);
  expect(JSON.parse(fs.readFileSync(installed, 'utf8')).features.memos.settings.defaults.listTitle).toBe('CLI rebuild memos');
  console.log('PASS: source pack dev initially installs, watches an edit of a declaration, and delivers a new accepted runtime');
} finally {
  try {
    await browser?.close();
  } finally {
    console.log(`Stopping pack dev supervisor ${child.pid} (exit=${child.exitCode}, signal=${child.signalCode})`);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    // Capture the owned supervisor's stack before the existing shutdown bound expires.
    const diagnostic = setTimeout(() => {
      if (process.platform === 'darwin' && child.pid && child.exitCode === null && child.signalCode === null) {
        const sample = spawn('/usr/bin/sample', [String(child.pid), '1', '1', '-file', `${output}.shutdown.txt`], { stdio: 'ignore' });
        const stop = setTimeout(() => sample.kill('SIGKILL'), 3_000);
        sample.once('error', () => clearTimeout(stop));
        sample.once('exit', () => clearTimeout(stop));
      }
    }, 10_000);
    diagnostic.unref();
    try {
      await Promise.race([
        closed,
        new Promise<never>((_, reject) => {
          const timer = setTimeout(() => reject(new Error(`pack dev cleanup exceeded 15s; see ${output}`)), 15_000);
          timer.unref();
        }),
      ]);
    } finally {
      clearTimeout(diagnostic);
      log.end();
      fs.writeFileSync(settingsFile, original);
      // A failed cleanup retains its private data for evidence; never remove a running app's database.
      if (child.exitCode !== null || child.signalCode !== null) fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  }
}
