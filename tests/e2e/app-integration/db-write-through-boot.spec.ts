// Offline row-writing tools hold `db-write.lock` by default so an app does not race them; passing
// `--allow-running-app` opts out. This keeps a real `apack db script --allow-running-app` writing
// across a restart of the real app: both have to come through it, and the app has to end up told.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { test, expect } from '@playwright/test';
import { launchApp, waitForAppReady, type LaunchedApp } from '@apackdev/tools/testing';
import { LINKED_PAGES, linksOf, PAGE_FIELDS } from './linked-pages.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const CLI = path.join(root, 'packages/tools/bin/apack.mjs');

test('an app starts while a script writes rows, and both come through', async () => {
  const testInfo = test.info();
  // Each close is bounded by the app's work rather than this clock (`launchApp`'s, which is `closeApp`). None keeps
  // Chromium's profile: every launch after one reads what the backend stored
  test.setTimeout(0);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-write-through-boot-'));
  const stop = path.join(userDataDir, 'stop');
  const script = path.join(userDataDir, 'writes.mjs');
  let app: LaunchedApp | undefined;
  const launch = async () => {
    app = await launchApp({ userDataDir, logFile: testInfo.outputPath(`app-${Date.now()}.log`) });
    await waitForAppReady(app.page);
    return app.page;
  };
  try {
    // Once, so the data dir holds a schema a tool can be held to
    await launch();
    await app!.close({ keepProfile: false });
    app = undefined;

    // What a page written with no app running links to is known when one next starts
    const env = { ...process.env, APACK_ENV: 'test' };
    const apackDb = async (...args: string[]) =>
      JSON.parse(
        (await promisify(execFile)(process.execPath, [CLI, 'db', ...args, '--data-dir', userDataDir, '-o', 'json'], { env })).stdout,
      );
    const [target, source] = (await apackDb('exec', LINKED_PAGES)) as string[];
    expect(await apackDb('query', linksOf(source)), 'no pack code ran in the tool').toEqual([]);
    await launch();
    expect(await apackDb('query', linksOf(source))).toEqual([target]);
    await app!.close({ keepProfile: false });
    app = undefined;

    fs.writeFileSync(
      script,
      `import fs from 'node:fs';
      export default async ({ db, EARS, log }) => {
        let written = 0;
        while (!fs.existsSync(${JSON.stringify(stop)})) {
          db.ears.create(EARS.Entity.Document, { ${PAGE_FIELDS}, title: 'written through boot ' + written });
          written++;
          if (written === 1) log('writing');
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
        return written;
      };`,
    );
    const tool = spawn(process.execPath, [CLI, 'db', 'script', script, '--allow-running-app', '--data-dir', userDataDir], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    tool.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    const exited = new Promise<number | null>((resolve) => tool.once('close', resolve));
    // Writing before the app starts, so its boot runs entirely beside the tool
    await new Promise<void>((resolve, reject) => {
      tool.stdout.on('data', (chunk) => {
        stdout += chunk;
        if (stdout.includes('writing')) resolve();
      });
      void exited.then(() => reject(new Error(`The script ended before writing: ${stderr}`)));
    });

    const page = await launch();
    fs.writeFileSync(stop, '');
    // 0 rather than 4: the app that started during the script was told of it
    expect(await exited, stderr).toBe(0);
    const written = Number(stdout.trim().split('\n').at(-1));
    expect(written, stderr).toBeGreaterThan(0);

    await expect(page.getByRole('heading', { name: 'Settings need attention' })).toHaveCount(0);
    const counted = await apackDb(
      'query',
      "return query(EARS.Entity.Document).pick(['title']).filter((page) => page.title.startsWith('written through boot')).length",
    );
    expect(counted, 'every commit landed').toBe(written);
  } finally {
    fs.writeFileSync(stop, '');
    await app?.close({ keepProfile: false });
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
