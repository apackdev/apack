// `apack db exec` writes from its own process, and tells the app nothing: the commit wakes it. This runs the real CLI
// against a running app's data dir, and the tree of pages is what shows the app heard: it draws a live view, and a view runs
// again only when its engine hears a commit.
import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { promisify } from 'node:util';
import type { Page } from '@playwright/test';
import { test, expect, type AppDriver } from '@apackdev/testing';
import { PAGES, rowOf } from '../pages-window.ts';
import { LINKED_PAGES, linksOf } from './linked-pages.ts';

const CLI = path.resolve(import.meta.dirname, '../../../packages/apack-cli/bin/apack.mjs');
/** The page the shipped pack brings */
const SHIPPED = 'Welcome to apack';

/** `apack db <args>` on the data dir, as a real process */
const apackDb = (dataDir: string, ...args: string[]) =>
  promisify(execFile)(process.execPath, [CLI, 'db', ...args, '--data-dir', dataDir], {
    env: { ...process.env, APACK_ENV: 'test' },
  });

/** Makes a page and shows the tree it is in */
async function pageInTree(app: AppDriver, appPage: Page, title: string): Promise<void> {
  await app.waitForSurface(PAGES);
  expect(await app.ask(PAGES, 'add', { page: { title } })).toMatchObject({ ok: true });
  await app.navigate(PAGES);
  await expect(rowOf(appPage, title)).toBeVisible();
}

/** Code that gives the page called `from` the title `to` */
const rename = (from: string, to: string) =>
  `write(query(EARS.Entity.Document).where('title', ${JSON.stringify(from)}).ids()[0]).set('title', ${JSON.stringify(to)})`;

test('a write from apack db exec shows in the running app, without a restart', async ({ app, appPage, electronApp }) => {
  await pageInTree(app, appPage, 'Written in the app');
  const dataDir = await electronApp.evaluate(() => process.env.APACK_USER_DATA_DIR);
  expect(dataDir, 'the app says which data dir it runs on').toBeTruthy();
  await apackDb(dataDir!, 'exec', rename('Written in the app', 'Changed from a terminal'));

  await expect(rowOf(appPage, 'Changed from a terminal')).toBeVisible();
  await expect(rowOf(appPage, 'Written in the app')).toHaveCount(0);
});

test('an invalid settings row from apack db exec is refused, and the app carries on', async ({ app, electronApp }) => {
  await app.waitForState('running.connected');
  const dataDir = await electronApp.evaluate(() => process.env.APACK_USER_DATA_DIR);
  const stored = async () =>
    (await apackDb(dataDir!, 'query', "return JSON.stringify(getRow('Settings-app')?.data ?? null)")).stdout.trim();
  const before = await stored();

  const refused = await apackDb(dataDir!, 'exec', "upsert(EARS.Entity.Settings, { id: 'Settings-app', data: 'not settings' })").then(
    () => null,
    (error: { code?: number; stderr?: string }) => error,
  );
  expect(refused?.code).toBe(1);
  expect(refused?.stderr).toContain('Nothing it wrote was kept');

  expect(await stored(), 'what was there stays').toBe(before);
  expect(await app.getState()).toBe('running.connected');
});

test('a tool killed right after committing is heard, with nothing committed in the app', async ({ app, appPage, electronApp }) => {
  await pageInTree(app, appPage, 'Before the tool');
  const dataDir = await electronApp.evaluate(() => process.env.APACK_USER_DATA_DIR);

  const script = path.join(dataDir!, 'killed.mjs');
  fs.writeFileSync(
    script,
    `export default ({ db, EARS }) => {
    const [id] = db.ears.query(EARS.Entity.Document).where('title', 'Before the tool').ids();
    db.ears.write(id).set('title', 'After a killed tool');
    process.kill(process.pid, 'SIGKILL');
  };`,
  );
  const refused = await apackDb(dataDir!, 'script', script).then(
    () => null,
    (error: { code?: number; stderr?: string }) => error,
  );
  expect(refused?.code, 'writable script refuses while the app runs without --allow-running-app').toBe(1);
  expect(refused?.stderr).toContain('--allow-running-app');

  const killed = await apackDb(dataDir!, 'script', script, '--allow-running-app').then(
    () => null,
    (error: { signal?: string }) => error,
  );
  expect(killed?.signal, 'the tool died as soon as it had committed').toBe('SIGKILL');

  await expect(rowOf(appPage, 'After a killed tool')).toBeVisible();
});

test('a reset from apack db starts the running app over, and it goes on working', async ({ app, appPage, electronApp }) => {
  await app.waitForSurface(PAGES);
  await app.navigate(PAGES);
  await expect(rowOf(appPage, SHIPPED)).toBeVisible();
  const dataDir = (await electronApp.evaluate(() => process.env.APACK_USER_DATA_DIR))!;

  await apackDb(dataDir, 'exec', rename(SHIPPED, 'Renamed before the reset'));
  await expect(rowOf(appPage, 'Renamed before the reset')).toBeVisible();
  const { stdout } = await apackDb(dataDir, 'reset', '--force', '--keep-keys');
  expect(stdout).toContain('running apack starts over');

  await expect(rowOf(appPage, SHIPPED)).toBeVisible();
  await expect(rowOf(appPage, 'Renamed before the reset')).toHaveCount(0);
  expect(await app.getState()).toBe('running.connected');
  await pageInTree(app, appPage, 'Made after the reset');
});

test('what a page that a tool writes links to is known in the running app', async ({ app, electronApp }) => {
  await app.waitForState('running.connected');
  const dataDir = (await electronApp.evaluate(() => process.env.APACK_USER_DATA_DIR))!;
  const [target, source] = JSON.parse((await apackDb(dataDir, 'exec', LINKED_PAGES, '-o', 'json')).stdout) as string[];
  await expect.poll(async () => JSON.parse((await apackDb(dataDir, 'query', linksOf(source), '-o', 'json')).stdout)).toEqual([target]);
});
