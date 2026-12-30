// The app as it comes by its next version: what it looks for and says, and what is on the disk after each way that it can
// go. The apps are made up and signed without a certificate. What checks, unpacks and replaces them is the system's own.
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { App, BrowserWindow } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installedVersion, type Release } from '@apackdev/host/app-releases';
import { writeApp, writeRelease, type MadeUpApp } from '@apackdev/host/testing/app-bundles';
import type { _AppUpdate } from '@apackdev/sdk/fe';
import { settles } from '@apackdev/sdk/testing';

const run = vi.hoisted(() => ({ env: 'test', isTour: false, urlScheme: 'apack' }));
vi.mock('../src/app-environment.ts', () => ({ getAppEnvironment: () => run }));
/** What `ps` would say runs from the app's bundle. None of these ever does */
const running = vi.hoisted(() => ({ list: [] as { pid: number; parentPid: number; command: string }[] }));
vi.mock('@apackdev/host/app-releases', async (original) => ({
  ...(await original<typeof import('@apackdev/host/app-releases')>()),
  processesOf: () => running.list,
}));

import { offerUpdates, type InstalledApp } from '../src/modules/app-updates.ts';
import { openAppWindow } from './app-window.ts';
import { dialog, resetElectronStub } from './electron-stub.ts';

const platform = process.platform;
const on = (system: NodeJS.Platform) => Object.defineProperty(process, 'platform', { value: system });

let root: string;
let applications: string;
let published: string;
/** What GitHub lists, and what was asked of it */
let releases: Release[];
let asked: string[];
let window: ReturnType<typeof openAppWindow>;
let openMainWindow: ReturnType<typeof vi.fn<() => Promise<BrowserWindow>>>;
let app: ReturnType<typeof electronApp>;

/** Electron's `app` as it quits: it says so twice, and whoever holds it back the first time asks for it again */
function electronApp() {
  const relaunch = vi.fn<(options: { execPath: string; args: string[] }) => void>();
  const fake = Object.assign(new EventEmitter(), {
    hasQuit: false,
    relaunch,
    getVersion: () => '0.4.0',
    quit: () => {
      let isHeld = false;
      fake.emit('before-quit', { preventDefault: () => (isHeld = true) });
      if (isHeld) return;
      fake.emit('will-quit');
      fake.hasQuit = true;
    },
  });
  return fake;
}

beforeEach(() => {
  resetElectronStub();
  Object.assign(run, { env: 'test', isTour: false });
  running.list = [];
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'app-updates-')));
  [applications, published] = ['Applications', 'published'].map((name) => path.join(root, name)) as [string, string];
  for (const folder of [applications, published]) fs.mkdirSync(folder);
  releases = [];
  asked = [];
  vi.stubGlobal('fetch', async (url: string, { signal }: RequestInit) => {
    signal?.throwIfAborted();
    asked.push(url);
    if (url.startsWith('https://api.github.com/')) return new Response(JSON.stringify(releases));
    return new Response(fs.readFileSync(path.join(published, path.basename(url))));
  });
  window = openAppWindow();
  openMainWindow = vi.fn(async () => window.window as unknown as BrowserWindow);
  app = electronApp();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  on(platform);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

const offer = () => offerUpdates(app as unknown as App, openMainWindow);
/** A release that is only listed: nothing of these is ever downloaded */
const listed = (version: string, end = 'mac-arm64.zip'): Release => {
  const file = `apack-${version}-${end}`;
  const assets = [file, `${file}.sha256`].map((name) => ({ name, browser_download_url: `https://releases.test/${name}`, size: 1 }));
  return { tag_name: `v${version}`, assets };
};
/** The steps that the window was told of, each once */
const steps = () => {
  const told = window.told.filter(([channel]) => channel === 'update:changed').map(([, update]) => (update as _AppUpdate | null)?.step);
  return told.map((step) => step?.is).filter((is, at, all) => is !== all[at - 1]);
};
const latest = async () => (await window.ask('update:get'))?.step;

describe('looking for a newer version', () => {
  beforeEach(() => {
    run.env = 'production';
  });

  it('tells the windows of the newest there is, and one that opens later', async () => {
    releases = [listed('0.4.1'), listed('0.5.0'), listed('0.4.0')];
    const found = {
      version: '0.5.0',
      current: '0.4.0',
      page: 'https://github.com/apackdev/apack/releases/tag/v0.5.0',
      step: { is: 'available', canInstall: platform === 'darwin' },
    };
    if (platform !== 'darwin') releases = [listed('0.5.0', platform === 'win32' ? 'win-x64.exe' : 'linux-x86_64.AppImage')];

    await offer()!.look();

    expect(window.told).toEqual([['update:changed', found]]);
    expect(await openAppWindow().ask('update:get')).toEqual(found);
  });

  it('asks GitHub for its list and nothing else, until the person says yes', async () => {
    on('darwin');
    releases = [listed('0.5.0')];

    await offer()!.look();
    app.quit();

    expect(asked).toEqual(['https://api.github.com/repos/apackdev/apack/releases?per_page=100&page=1']);
    expect(app.relaunch).not.toHaveBeenCalled();
  });

  it('says nothing when this is the newest, or GitHub does not answer', async () => {
    on('darwin');
    releases = [listed('0.4.0')];
    const updates = offer()!;
    await updates.look();
    expect(await window.ask('update:get')).toBeNull();

    vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('fetch failed')));
    await updates.look();
    expect(await window.ask('update:get')).toBeNull();
    expect(openMainWindow).not.toHaveBeenCalled();
  });

  it.each([
    ['from source', { env: 'development' }],
    ['of a local build', { env: 'preview' }],
    ['in a test', { env: 'test' }],
    ['that shows somebody around', { env: 'production', isTour: true }],
  ])('is nothing for an app %s', async (_what, environment) => {
    Object.assign(run, environment);

    expect(offer()).toBeUndefined();
    expect(await window.ask('update:get')).toBeNull();
    expect(asked).toEqual([]);
  });

  it.each([
    ['win32', 'win-x64.exe'],
    ['linux', 'linux-x86_64.AppImage'],
  ] as const)('sends the person to its page on %s, and installs nothing', async (system, end) => {
    on(system);
    releases = [listed('0.5.0', end), listed('0.6.0')];

    await offer()!.look();
    window.tell('update:install');

    expect(await window.ask('update:get')).toMatchObject({ version: '0.5.0', step: { is: 'available', canInstall: false } });
    expect(asked).toHaveLength(1);
  });

  describe('for the person who asks in the menu', () => {
    beforeEach(() => on('darwin'));
    const said = () => vi.spyOn(dialog, 'showMessageBox') as unknown as ReturnType<typeof vi.fn>;

    it('shows it in the main window', async () => {
      releases = [listed('0.5.0')];
      const boxes = said();

      await offer()!.lookForPerson();

      expect(openMainWindow).toHaveBeenCalledOnce();
      expect(window.told.at(-1)).toEqual(['update:open']);
      expect(boxes).not.toHaveBeenCalled();
    });

    it('says that this is the newest', async () => {
      const boxes = said();
      await offer()!.lookForPerson();
      expect(boxes.mock.lastCall![0]).toEqual({ message: 'apack 0.4.0 is the newest version.' });
      expect(openMainWindow).not.toHaveBeenCalled();
    });

    it('says why it could not look', async () => {
      const boxes = said();
      vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('fetch failed')));
      await offer()!.lookForPerson();
      expect(boxes.mock.lastCall![0]).toMatchObject({
        message: "Couldn't look for a newer version",
        detail: "GitHub couldn't be reached (fetch failed). Check your connection and try again.",
      });
    });
  });
});

describe.skipIf(platform !== 'darwin')('installing it on a Mac', () => {
  let bundle: string;
  /** An installed app, and what it finds once it has looked: this release of it */
  async function found(next: Partial<MadeUpApp> = {}): Promise<void> {
    bundle = writeApp(applications, { version: '0.4.0' });
    vi.stubEnv('APACK_TEST_INSTALLED_APP', JSON.stringify({ channel: 'production', version: '0.4.0', bundle } satisfies InstalledApp));
    releases = [writeRelease(published, { version: '0.5.0', ...next })];
    await offer()!.look();
  }
  const reaches = (is: _AppUpdate['step']['is']) => settles(async () => expect((await latest())?.is).toBe(is));
  const inApplications = () => fs.readdirSync(applications).filter((name) => name !== 'apack.app');

  it('puts it in the place of the app that quits, and starts it', async () => {
    await found();
    app.relaunch.mockImplementation(() => expect(installedVersion(bundle), 'its helper runs from the old one').toBe('0.4.0'));

    window.tell('update:install');
    await reaches('ready');
    expect(installedVersion(bundle), 'nothing is changed under an app that runs').toBe('0.4.0');
    window.tell('update:restart');

    expect(steps()).toEqual(['available', 'downloading', 'ready']);
    expect(app.hasQuit).toBe(true);
    expect(app.relaunch.mock.calls).toEqual([[{ execPath: path.join(bundle, 'Contents/MacOS/apack'), args: process.argv.slice(1) }]]);
    expect(installedVersion(bundle)).toBe('0.5.0');
    expect(inApplications()).toEqual([]);
  });

  it('says how much of it is there', async () => {
    await found();
    window.tell('update:install');
    await reaches('ready');

    const parts = window.told.flatMap(([, update]) => {
      const step = (update as _AppUpdate).step;
      return step.is === 'downloading' ? [step.part] : [];
    });
    expect(parts[0]).toBe(0);
    expect(parts.at(-1)).toBe(1);
    expect(parts, 'each once').toEqual([...new Set(parts)]);
  });

  it('puts it in place as the person quits by themself, and does not start it', async () => {
    await found();
    window.tell('update:install');
    await reaches('ready');

    app.quit();

    expect(installedVersion(bundle)).toBe('0.5.0');
    expect(app.relaunch).not.toHaveBeenCalled();
    expect(inApplications()).toEqual([]);
  });

  it('is given up by the person, or by the quit that waits for it to be cleared away', async () => {
    await found();
    window.tell('update:install');
    window.tell('update:cancel');
    await reaches('available');
    expect(inApplications()).toEqual([]);

    window.tell('update:install');
    app.quit();
    expect(app.hasQuit).toBe(false);
    await settles(() => expect(app.hasQuit).toBe(true));
    expect(installedVersion(bundle)).toBe('0.4.0');
    expect(inApplications()).toEqual([]);
  });

  it('is given up as well where that is only heard once it is all but ready, or ready', async () => {
    await found();
    const rm = fs.promises.rm.bind(fs.promises);
    // The last there is to do, which nothing can call off
    const cleared = vi.spyOn(fs.promises, 'rm').mockImplementationOnce((...args) => {
      window.tell('update:cancel');
      return rm(...args);
    });
    window.tell('update:install');
    await reaches('available');
    expect(cleared).toHaveBeenCalled();
    expect(steps()).toEqual(['available', 'downloading', 'available']);
    expect(inApplications()).toEqual([]);

    window.tell('update:install');
    await reaches('ready');
    window.tell('update:cancel');
    expect((await latest())?.is).toBe('available');
    expect(inApplications()).toEqual([]);

    window.tell('update:restart');
    expect(app.hasQuit).toBe(false);
    app.quit();
    expect(installedVersion(bundle)).toBe('0.4.0');
  });

  it.each<[string, () => Promise<void>, string]>([
    ['is signed by somebody else', () => found({ signer: 'somebody else' }), "The download isn't signed by who signed the app"],
    [
      'arrives damaged',
      async () => {
        await found();
        fs.appendFileSync(path.join(published, 'apack-0.5.0-mac-arm64.zip'), 'x');
      },
      'is damaged',
    ],
    [
      'would go where this account may write nothing',
      async () => {
        await found();
        fs.chmodSync(applications, 0o555);
      },
      'Your account may not change',
    ],
    [
      'would replace an app that nobody signed',
      async () => {
        await found();
        writeApp(applications, { version: '0.4.0', signer: null });
      },
      "isn't signed",
    ],
    [
      'the command line is at work on',
      async () => {
        await found();
        const holder = { pid: process.ppid, machine: os.hostname(), what: 'apack upgrade', since: '' };
        fs.writeFileSync(path.join(applications, '.apack.manage.lock'), JSON.stringify(holder));
      },
      'Another app operation is running: apack upgrade',
    ],
  ])('leaves the app as it was when the new one %s, and says so', async (_what, prepare, says) => {
    await prepare();
    const before = fs.readdirSync(applications);

    window.tell('update:install');
    await reaches('failed');
    fs.chmodSync(applications, 0o755);

    expect(await latest()).toEqual({ is: 'failed', message: expect.stringContaining(says) });
    expect(installedVersion(bundle)).toBe('0.4.0');
    expect(fs.readdirSync(applications)).toEqual(before);
  });

  // What a disk image answers, and a full disk. Neither is made here: whatever fails on the way fails with its code
  it.each([
    ['EROFS', 'Move it to your Applications folder'],
    ['ENOSPC', "There isn't enough space on the disk"],
  ])('says what the person can do where the disk answers %s', async (code, says) => {
    await found();
    vi.stubGlobal('fetch', () => Promise.reject(Object.assign(new Error(`${code}: open`), { code })));
    window.tell('update:install');
    await reaches('failed');
    expect(await latest()).toEqual({ is: 'failed', message: expect.stringContaining(says) });
  });

  it('can be tried again after it failed', async () => {
    await found();
    const zip = path.join(published, 'apack-0.5.0-mac-arm64.zip');
    const whole = fs.readFileSync(zip);
    fs.writeFileSync(zip, 'half');
    window.tell('update:install');
    await reaches('failed');

    fs.writeFileSync(zip, whole);
    window.tell('update:install');
    await reaches('ready');
  });

  describe('while another copy of the app runs', () => {
    const copy = (command = path.join(bundle, 'Contents/MacOS/apack')) => ({ pid: 4242, parentPid: 1, command });

    it('does not restart, and says why', async () => {
      await found();
      window.tell('update:install');
      await reaches('ready');
      // What this app runs itself, and its command line, are none
      const executable = path.join(bundle, 'Contents/MacOS/apack');
      running.list = [{ ...copy(), pid: process.pid }, { ...copy(), parentPid: process.pid }, copy(`${executable} /x/apack.mjs doctor`)];
      running.list.push(copy(`${executable} --inspect=0`));

      window.tell('update:restart');
      expect(app.hasQuit).toBe(false);
      expect(await latest()).toEqual({ is: 'ready', refusal: 'Another copy of apack is running (process 4242). Quit that one first.' });

      running.list.pop();
      window.tell('update:restart');
      expect(installedVersion(bundle)).toBe('0.5.0');
    });

    it('leaves that its files when this one quits', async () => {
      await found();
      window.tell('update:install');
      await reaches('ready');
      running.list = [copy()];

      app.quit();

      expect(installedVersion(bundle)).toBe('0.4.0');
      expect(inApplications()).toEqual([]);
    });
  });

  it('starts the app that was there when the new one could not be put in place, and says so', async () => {
    await found();
    window.tell('update:install');
    await reaches('ready');
    const box = vi.spyOn(dialog, 'showErrorBox');
    fs.chmodSync(applications, 0o555);

    window.tell('update:restart');
    fs.chmodSync(applications, 0o755);

    expect(app.relaunch).toHaveBeenCalledOnce();
    expect(installedVersion(bundle)).toBe('0.4.0');
    expect(box).toHaveBeenCalledWith('apack is still 0.4.0', expect.stringContaining('Your account may not change'));
  });
});
