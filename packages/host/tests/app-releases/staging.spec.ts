// A release on its way to a Mac's disk, with the system's own programs over a made-up one: what is there at the end of it,
// and that nothing is when something goes wrong.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installedVersion,
  pickAppRelease,
  requirementOf,
  runProgram,
  stageRelease,
  type Download,
  type RunProgram,
} from '../../src/app-releases/index.ts';
import { downloadFrom, writeApp, writeRelease, type MadeUpApp } from '../../src/testing/app-bundles.ts';

describe.skipIf(process.platform !== 'darwin')('stageRelease', () => {
  let root: string;
  let applications: string;
  let published: string;
  let appPath: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-release-'));
    // Where the download goes on its way, which is to be empty again too
    vi.stubEnv('TMPDIR', folder('tmp'));
    applications = folder('Applications');
    published = folder('published');
    appPath = writeApp(applications, { version: '0.4.0' });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  function folder(name: string): string {
    const made = path.join(root, name);
    fs.mkdirSync(made);
    return made;
  }

  const stage = async (app: MadeUpApp, options: Partial<Parameters<typeof stageRelease>[0]> = {}) =>
    stageRelease({
      release: pickAppRelease([writeRelease(published, app)], 'production')!,
      channel: 'production',
      appPath,
      requirement: (await requirementOf(appPath))!,
      download: downloadFrom(published),
      ...options,
    });
  /** The app is as it was, and nothing was left behind anywhere */
  const expectUntouched = () => {
    expect(fs.readdirSync(applications)).toEqual(['apack.app']);
    expect(installedVersion(appPath)).toBe('0.4.0');
    expect(fs.readdirSync(path.join(root, 'tmp'))).toEqual([]);
  };

  it('leaves the new app beside the old one, whole, and the old one as it was', async () => {
    const parts: number[] = [];

    const staged = await stage({ version: '0.4.1' }, { onProgress: (part) => parts.push(part) });

    expect(fs.readdirSync(applications).toSorted()).toEqual([path.basename(staged), 'apack.app'].toSorted());
    expect(path.basename(staged)).toMatch(/^\.apack\.app\.installing-/);
    expect(installedVersion(staged)).toBe('0.4.1');
    fs.accessSync(path.join(staged, 'Contents', 'MacOS', 'apack'), fs.constants.X_OK);
    expect(parts.at(-1)).toBe(1);
    fs.rmSync(staged, { recursive: true });
    expectUntouched();
  });

  it.each<[string, MadeUpApp, Partial<Parameters<typeof stageRelease>[0]>, string]>([
    ['is signed by somebody else', { version: '0.4.1', signer: 'somebody else' }, {}, "isn't signed by who signed the app"],
    ['is signed by nobody', { version: '0.4.1', signer: null }, {}, "isn't signed by who signed the app"],
    ['arrives damaged', { version: '0.4.1' }, { download: async () => Readable.from([Buffer.from('noise')]) }, 'is damaged'],
    [
      "can't be had",
      { version: '0.4.1' },
      { download: async () => Promise.reject(new TypeError('fetch failed')) },
      "GitHub couldn't be reached",
    ],
  ])('refuses one that %s, and leaves nothing of it', async (_what, app, options, says) => {
    await expect(stage(app, options)).rejects.toThrow(says);
    expectUntouched();
  });

  it('refuses one that is of another version than it is published as', async () => {
    const release = pickAppRelease([writeRelease(published, { version: '0.4.1' })], 'production')!;

    await expect(stage({ version: '0.4.1' }, { release: { ...release, version: '0.4.2' } })).rejects.toThrow('does not match apack 0.4.2');
    expectUntouched();
  });

  it('leaves nothing when the disk is full halfway', async () => {
    const run: RunProgram = async (command, args, signal) => {
      await runProgram(command, args, signal);
      if (command === 'ditto') throw Object.assign(new Error('ditto failed'), { stderr: 'ditto: No space left on device' });
      return '';
    };

    await expect(stage({ version: '0.4.1' }, { run })).rejects.toThrow('ditto failed');
    expectUntouched();
  });

  it.each(['the download', 'unpacking it'])('is given up in the middle of %s', async (when) => {
    const given = new AbortController();
    const from = downloadFrom(published);
    const download: Download = async (url, signal) => {
      if (when !== 'the download' || url.endsWith('.sha256')) return from(url, signal);
      // The bytes of a server that has stopped sending them
      return new Readable({ read: () => given.abort(new Error('Given up')) });
    };
    const run: RunProgram = async (command, args, signal) => {
      if (command === 'ditto') given.abort(new Error('Given up'));
      return runProgram(command, args, signal);
    };

    await expect(stage({ version: '0.4.1' }, { download, run, signal: given.signal })).rejects.toThrow();
    expect(given.signal.aborted).toBe(true);
    expectUntouched();
  });
});
