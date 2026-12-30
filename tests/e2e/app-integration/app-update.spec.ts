// A newer version of the app, from the window that offers it to its start in the place of the old one, with the real
// processes. No run may replace the app under test, so the app they replace is one made for this: its new version is signed
// and packed as a release is, comes from a server of the spec's own, and writes down that it was started.
import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, test } from '@playwright/test';
import type { Release } from '@apackdev/host/app-releases';
import { writeApp, writeRelease } from '@apackdev/host/testing/app-bundles';
import { createAppDriver, launchApp, removeDataDir, waitForAppReady, type LaunchedApp } from '@apackdev/tools/testing';

const TERMINAL = 'default-setup/terminal';

test.skip(process.platform !== 'darwin', 'Only an app on a Mac replaces itself');

let folder: string;
let github: http.Server;
/** What GitHub lists, and what was asked of it */
let releases: Release[];
let requests: http.IncomingMessage[];
let app: LaunchedApp | undefined;
/** The shell that goes on without the app, until it is closed */
let keptShell: number | undefined;

const inFolder = (name: string) => path.join(folder, name);

test.beforeEach(async () => {
  // Each close is bounded by the app's work rather than this clock (`launchApp`'s, which is `closeApp`)
  test.setTimeout(0);
  folder = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'apack-update-'));
  for (const name of ['data', 'installed', 'published', 'site']) fs.mkdirSync(inFolder(name));
  releases = [];
  requests = [];
  github = http.createServer((request, response) => {
    requests.push(request);
    const { pathname } = new URL(request.url!, 'http://localhost');
    if (pathname === '/releases') response.end(JSON.stringify(releases));
    else fs.createReadStream(path.join(inFolder('published'), path.basename(pathname))).pipe(response);
  });
  await new Promise<void>((resolve) => github.listen(0, '127.0.0.1', resolve));
});
test.afterEach(async () => {
  await app?.close({ keepProfile: false });
  app = undefined;
  if (keptShell !== undefined) process.kill(keptShell, 'SIGHUP');
  keptShell = undefined;
  await new Promise((resolve) => github.close(resolve));
  await removeDataDir(folder);
});

test('is offered with what a restart ends, and takes the place of the app, which leaves what was kept running', async () => {
  const address = `http://127.0.0.1:${(github.address() as AddressInfo).port}`;
  const bundle = writeApp(inFolder('installed'), { version: '0.4.0' });
  const started = inFolder('started');
  const does = `cat "$(dirname "$0")/../Resources/read.txt" > '${started}'`;
  releases.push(writeRelease(inFolder('published'), { version: '0.5.0', address, does }));

  /** Starts the app, which takes itself for the one in the folder */
  const launch = async (version: string) => {
    const installed = { channel: 'production', version, bundle, releases: `${address}/releases` };
    app = await launchApp({
      userDataDir: inFolder('data'),
      env: { APACK_TEST_INSTALLED_APP: JSON.stringify(installed), GITHUB_TOKEN: 'not-for-this' },
      logFile: test.info().outputPath(`app-${version}.log`),
    });
    await waitForAppReady(app.page);
    return { ...app, driver: createAppDriver(app.page, test.info().outputDir, app.app.process().pid) };
  };

  const { app: electron, page, driver } = await launch('0.4.0');
  const openTerminal = async () => {
    const opened = await driver.ask(TERMINAL, 'CREATE', { cwd: inFolder('site') });
    expect(opened).toMatchObject({ ok: true, value: { pid: expect.any(Number) } });
    return (opened as { value: { id: string; pid: number } }).value;
  };
  const kept = await openTerminal();
  expect(await driver.ask(TERMINAL, 'KEEP', { terminalId: kept.id, kept: true })).toMatchObject({ ok: true });
  keptShell = kept.pid;
  await driver.send(TERMINAL, { type: 'INPUT', terminalId: kept.id, data: 'sleep 1001\r' });
  await driver.send(TERMINAL, { type: 'INPUT', terminalId: (await openTerminal()).id, data: 'sleep 1002\r' });

  await page.getByRole('button', { name: 'apack 0.5.0 is available' }).click();
  const notice = page.getByRole('dialog');
  await expect(notice).toContainText('You have 0.4.0.');
  await expect(notice.getByRole('listitem')).toHaveText(['The terminal “site”: sleep 1002']);
  const quit = new Promise<void>((resolve) => electron.once('close', () => resolve()));
  await notice.getByRole('button', { name: 'Update and restart' }).click();
  await quit;
  app = undefined;

  await expect
    .poll(() => fs.existsSync(started) && fs.readFileSync(started, 'utf8'), 'it is started, from the place of the old one')
    .toBe('0.5.0');
  expect(fs.readdirSync(inFolder('installed')), 'nothing is left beside it').toEqual(['apack.app']);
  expect(requests.map(({ url }) => url)).toEqual([
    '/releases?per_page=100&page=1',
    '/apack-0.5.0-mac-arm64.zip.sha256',
    '/apack-0.5.0-mac-arm64.zip',
  ]);
  expect(
    requests.filter(({ headers }) => headers.authorization),
    'GitHub is not told who asks',
  ).toEqual([]);

  const { driver: updated } = await launch('0.5.0');
  const terminals = await updated.ask(TERMINAL, 'LIST');
  expect(terminals).toMatchObject({
    ok: true,
    value: expect.arrayContaining([expect.objectContaining({ id: kept.id, pid: kept.pid, active: true })]),
  });
  expect(await updated.ask(TERMINAL, 'CLOSE', { terminalId: kept.id })).toMatchObject({ ok: true });
  keptShell = undefined;
});
