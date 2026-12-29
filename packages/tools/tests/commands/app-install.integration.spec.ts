import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { firstRequirement, installedVersion, runProgram, type Release, type RunProgram } from '@apackdev/host/app-releases';
import { downloadFrom, writeRelease } from '@apackdev/host/testing/app-bundles';
import { manageInstalledApp } from '../../src/app/installed-app.ts';

it.skipIf(process.platform !== 'darwin' || process.arch !== 'arm64')(
  'installs, upgrades and removes a real app, zipped and signed, and keeps its links, its permissions and the user data',
  async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-install-integration-'));
    onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
    const [applications, published] = ['Applications', 'published'].map((name) => path.join(root, name)) as [string, string];
    for (const folder of [applications, published]) fs.mkdirSync(folder);
    const data = path.join(root, 'user-data');
    fs.writeFileSync(data, 'keep me');

    let releases: Release[] = [];
    // No app has a signature that Apple knows here, so a first one passes for having it. The next is held to that of the first
    const run: RunProgram = async (command, args, signal) =>
      args.includes(`-R=${firstRequirement('production')}`) ? '' : runProgram(command, args, signal);
    const quit = vi.fn(async () => {});
    const deps = {
      applicationsDir: applications,
      quit,
      run,
      log: () => {},
      listReleases: async () => releases,
      download: downloadFrom(published),
    };
    const app = path.join(applications, 'apack.app');

    releases = [writeRelease(published, { version: '0.4.0' })];
    await manageInstalledApp({ action: 'install', channel: 'production', version: '0.4.0' }, deps);
    expect(installedVersion(app)).toBe('0.4.0');
    fs.accessSync(path.join(app, 'Contents', 'MacOS', 'apack'), fs.constants.X_OK);
    expect(fs.readlinkSync(path.join(app, 'Contents', 'Resources', 'link.txt'))).toBe('read.txt');
    await expect(manageInstalledApp({ action: 'install', channel: 'production' }, deps)).rejects.toThrow('--replace');

    releases = [writeRelease(published, { version: '0.4.1', signer: 'somebody else' }), ...releases];
    await expect(manageInstalledApp({ action: 'upgrade', channel: 'production' }, deps)).rejects.toThrow("isn't signed by who signed");
    expect(installedVersion(app)).toBe('0.4.0');
    expect(quit).not.toHaveBeenCalled();

    releases = [writeRelease(published, { version: '0.4.2' }), ...releases];
    await manageInstalledApp({ action: 'upgrade', channel: 'production' }, deps);
    expect(installedVersion(app)).toBe('0.4.2');
    expect(quit).toHaveBeenCalledOnce();
    expect(fs.readdirSync(applications)).toEqual(['apack.app']);

    await manageInstalledApp({ action: 'uninstall', channel: 'production' }, deps);
    expect(fs.readdirSync(applications)).toEqual([]);
    expect(fs.readFileSync(data, 'utf8')).toBe('keep me');
  },
);
