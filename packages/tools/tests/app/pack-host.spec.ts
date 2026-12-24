// Which app a pack command runs, and what the processes it starts are told of that choice
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deriveHost,
  hostPackagesDir,
  parseHostFlags,
  resolvePackHost,
  resolveRepositoryHost,
  type HostResolutionOptions,
} from '../../src/app/pack-host.ts';
import { fixtureEnv } from '../../src/commands/test.ts';
import { cliBin } from '../../src/utils.ts';
import { write } from '../_support/pack-builds.ts';

let parent: string;
beforeEach(() => {
  parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-pack-host-')));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(parent, { recursive: true, force: true });
});

/** What a host is looked at for in an apack checkout. Without `built`, nobody has built the app in it */
function checkout(name: string, { built = true } = {}): string {
  const root = path.join(parent, name);
  write(root, {
    'package.json': JSON.stringify({ version: '0.4.0' }),
    'packages/entry-point.mjs': '',
    'node_modules/electron/package.json': '{}',
    ...(built && { 'packages/main/dist/index.js': '', 'packages/renderer/dist/index.html': '' }),
  });
  return root;
}

/** A packaged app, by the folder a person names */
function packaged(name: string, channel = 'beta'): { app: string; executable: string } {
  const app = path.join(parent, `${name}.app`);
  write(app, {
    'Contents/MacOS/apack Beta': '',
    'Contents/Resources/app/build-manifest.json': JSON.stringify({ channel, version: '0.4.0-beta.2', productName: 'apack Beta' }),
    'Contents/Resources/app/packages/server/package.json': '{}',
  });
  const executable = path.join(app, 'Contents/MacOS/apack Beta');
  fs.chmodSync(executable, 0o755);
  return { app, executable };
}

const options = (over: Partial<HostResolutionOptions> = {}): HostResolutionOptions => ({
  flags: { args: [] },
  hostVersion: '*',
  from: parent,
  env: {},
  checkout: () => undefined,
  ...over,
});

describe('the app a pack runs in', () => {
  it('is the one named on the command line, then in the environment, then the checkout the pack is linked to', () => {
    const [flag, exported, linked] = ['flag', 'exported', 'linked'].map((name) => checkout(name)) as [string, string, string];
    const all = options({ flags: { host: flag, args: [] }, env: { APACK_HOST: exported }, checkout: () => linked });
    expect(deriveHost(all)).toEqual({ from: '--host', target: { kind: 'source', root: flag } });
    expect(deriveHost({ ...all, flags: { args: [] } })).toEqual({ from: 'APACK_HOST', target: { kind: 'source', root: exported } });
    for (const env of [{}, { APACK_HOST: '' }]) {
      expect(deriveHost({ ...all, flags: { args: [] }, env })).toEqual({
        from: 'the checkout this pack is linked to',
        target: { kind: 'source', root: linked },
      });
    }
  });

  it('has to be named for a pack that is linked to no checkout', () => {
    expect(() => deriveHost(options())).toThrow(/No app to run this pack in\. Name one with --host <path> or APACK_HOST/);
  });

  it('may be a packaged app, by its folder', () => {
    const { app, executable } = packaged('Installed');
    expect(deriveHost(options({ env: { APACK_HOST: app } })).target).toEqual({ kind: 'packaged', executable, version: '0.4.0-beta.2' });
    expect(() => deriveHost(options({ env: { APACK_HOST: packaged('Unknown', 'nightly').app } }))).toThrow(/nightly/);
  });

  // Another app would be one the pack isn't compiled against, so none is taken in its place
  it('is refused when it cannot be started, saying what is missing', () => {
    const unbuilt = checkout('unbuilt', { built: false });
    const missing = /packages\/main\/dist is missing \(run npm run build:default-setup && npm run build:runtime\)/;
    expect(() => deriveHost(options({ checkout: () => unbuilt }))).toThrow(missing);
    expect(() => deriveHost(options({ flags: { host: unbuilt, args: [] } }))).toThrow(missing);
    expect(() => deriveHost(options({ flags: { host: path.join(parent, 'nothing'), args: [] } }))).toThrow('not an apack checkout');
    expect(() => resolveRepositoryHost(path.join(parent, 'nothing'))).toThrow('not an apack checkout');
  });

  it('is said, and has to be a version the pack takes', () => {
    const root = checkout('stated');
    const named = options({ flags: { host: root, args: [] } });
    expect(resolvePackHost(named)).toEqual({ kind: 'source', root });
    expect(console.error).toHaveBeenLastCalledWith(`Using apack from ${root} (--host)`);
    expect(() => resolvePackHost({ ...named, hostVersion: '>=0.5.0' })).toThrow('Host 0.4.0 does not satisfy hostVersion >=0.5.0');

    // A prerelease is in a range that names released versions
    const installed = options({ flags: { host: packaged('Installed').app, args: [] }, hostVersion: '>=0.3.0' });
    expect(resolvePackHost(installed)).toMatchObject({ version: '0.4.0-beta.2' });
    expect(console.error).toHaveBeenLastCalledWith('Using apack beta 0.4.0-beta.2 (--host)');
  });

  it('is found from the home folder', () => {
    vi.stubEnv('HOME', parent);
    vi.stubEnv('USERPROFILE', parent);
    const root = checkout('home');
    expect(deriveHost(options({ env: { APACK_HOST: '~/home' } })).target).toEqual({ kind: 'source', root });
    expect(parseHostFlags(['--host', '~/home']).host).toBe(root);
  });
});

describe('the flags about the app', () => {
  it('are taken out of what the runner is given', () => {
    expect(parseHostFlags(['--host', '/repo', '-g', 'renders', '--release', 'smoke', '--prebuilt'])).toEqual({
      host: path.resolve('/repo'),
      release: true,
      prebuilt: true,
      args: ['-g', 'renders', 'smoke'],
    });
    expect(parseHostFlags(['--host=beta']).host).toBe(path.resolve('beta'));
  });

  it.each([
    [['--host'], '--host needs a path'],
    [['--host', '--release'], '--host needs a path'],
    [['--host', 'one', '--host=two'], 'Specify --host once'],
    [['--release=false'], '--release does not take a value'],
    [['--prebuilt=true'], '--prebuilt does not take a value'],
  ])('are refused as %j', (args, problem) => {
    expect(() => parseHostFlags(args)).toThrow(problem);
  });
});

describe('the packs an app ships', () => {
  it('are in the app a person names, or in the one that started this command', () => {
    // Nothing is started, so a checkout nobody has built will do
    const root = checkout('unbuilt', { built: false });
    const { app, executable } = packaged('Installed');
    const shipped = path.join(app, 'Contents/Resources/app/packages');
    expect(hostPackagesDir(root, { APACK_HOST: app })).toBe(path.join(root, 'packages'));
    expect(hostPackagesDir(undefined, { APACK_HOST: app, APACK_HOST_ROOT: root })).toBe(shipped);
    expect(hostPackagesDir(undefined, { APACK_HOST_EXECUTABLE: executable })).toBe(shipped);
    expect(hostPackagesDir(undefined, { APACK_HOST_ROOT: root })).toBe(path.join(root, 'packages'));
  });

  it('need an app that is one', () => {
    expect(() => hostPackagesDir(undefined, {})).toThrow(/Which app is the pack for\? Name one with --host <path>/);
    expect(() => hostPackagesDir(parent, {})).toThrow(`Not an app: it has no ${path.join(parent, 'packages')}`);
  });
});

describe('what the test runner is told', () => {
  const app = { kind: 'source', root: '/repo' } as const;

  // The whole environment, since a variable the runner reads under another name than the one removed here reads as absent
  it('is one app, one pack and no data folder of the shell it runs in', () => {
    const shell = {
      APACK_HOST: 'beta',
      APACK_HOST_ROOT: '/stale',
      APACK_HOST_EXECUTABLE: '/stale-exe',
      APACK_PACK_RELEASE: '1',
      APACK_PACK_PREBUILT: '1',
      PACK_DIR: '/other',
      E2E_DATA_DIR: '/the/users/own',
      E2E_SCREENSHOT_DIR: '/elsewhere',
      E2E_REPORT_DIR: '/elsewhere',
      HOME: '/home',
    };
    expect(fixtureEnv(app, undefined, shell)).toEqual({ APACK_HOST_ROOT: '/repo', APACK_CLI: cliBin(), HOME: '/home' });
    expect(fixtureEnv({ kind: 'packaged', executable: '/exe', version: '1.0.0' }, '/pack', shell, { release: true })).toEqual({
      APACK_HOST_EXECUTABLE: '/exe',
      APACK_CLI: cliBin(),
      APACK_PACK_RELEASE: '1',
      PACK_DIR: '/pack',
      HOME: '/home',
    });
    expect(fs.existsSync(cliBin())).toBe(true);
  });

  it("is never to load the checkout's source, which no installed pack does", () => {
    const optionsFor = (NODE_OPTIONS: string) => fixtureEnv(app, undefined, { NODE_OPTIONS }).NODE_OPTIONS;
    expect(optionsFor('--conditions=@apackdev/source --max-old-space-size=4096')).toBe('--max-old-space-size=4096');
    expect(optionsFor('--conditions=@apackdev/source')).toBeUndefined();
    const kept = fixtureEnv(app, undefined, { NODE_OPTIONS: '--conditions=@apackdev/source' }, { keepSourceCondition: true });
    expect(kept.NODE_OPTIONS).toBe('--conditions=@apackdev/source');
  });
});
