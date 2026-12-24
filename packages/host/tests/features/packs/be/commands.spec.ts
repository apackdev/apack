// What the app does with packs when it is asked to, over real installs in a data dir of its own. Whoever asks is
// answered how it went; everyone who follows the packs sees what it changed.
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import * as path from 'node:path';
import type { EARS } from '@elmdb/ears';
import { testPack } from '@apackdev/host/testing';
import { contentFile, CONTENT_INDEX_FILE, createFormatApplier } from '@apackdev/sdk/content';
import { transact, untypedCreate, untypedQuery, untypedWrite } from '@apackdev/sdk/ears';
import { resolveAppEnvironment } from '@apackdev/sdk/utils';
import { entity, text } from '@apackdev/sdk/define';
import { resetTestData, startTestRuntime, takeSystemErrors, testPacks } from '@apackdev/sdk/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appliedContent, appState } from '../../../../src/app-state/index.ts';
import type { PacksAsks } from '../../../../src/features/packs/asks.ts';
import { readAppPackSources } from '../../../../src/packs/app-sources.ts';
import {
  forgetPacksExcept,
  readInstalledPacks,
  savePackEnabled,
  userInstallRow,
  writeInstalledPacks,
} from '../../../../src/packs/installed.ts';
import { installPackFromLocal, restoreShippedPack } from '../../../../src/packs/installer.ts';
import { PACK_LAYOUT, readPackBuild } from '../../../../src/packs/layout.ts';
import { applyPacks } from '../../../../src/packs/runtime/apply.ts';
import { recoverStagingDirs } from '../../../../src/packs/staging.ts';
import { reseal, writeBuild } from '../../../../src/testing/builds.ts';
import { registry } from '../../../packs/runtime/test-host.ts';
import { busy, PACK_ID, packSource, placed, refused, runningPack, runPacks, start, stubRelease, useDataDir } from './running-packs.ts';

const dataDir = useDataDir();
const installedDir = (id = PACK_ID) => path.join(resolveAppEnvironment().packsDir, id);
const installedVersion = () => readPackBuild(installedDir()).manifest.version;
const record = (id = PACK_ID) => readInstalledPacks().find((row) => row.id === id);
/** The pack at 1.0.0, installed from the releases of a repository, which its updates come from too */
const installFrom = (repository: string) =>
  installPackFromLocal(packSource('1.0.0'), undefined, {
    installedPacksFile: resolveAppEnvironment().installedPacksFile,
    recordRow: userInstallRow(repository, 'enable'),
  });

afterEach(() => {
  vi.restoreAllMocks();
  syncBuiltinESMExports();
  vi.unstubAllGlobals();
});

describe('installing over a pack that is already running', () => {
  it('shows no window a moment in which the pack does not run', async () => {
    await installPackFromLocal(packSource('1.0.0'));
    start();
    using packs = await runPacks();
    const before = runningPack()!.registrationId;

    expect(await packs.ask('install', { packSlug: packSource('2.0.0'), sourceKind: 'local' })).toEqual(placed('2.0.0'));

    expect(packs.ran()).not.toContain(false);
    expect(runningPack()!.registrationId).not.toBe(before);
    expect(packs.told).toContain('RELOAD_PACK');
    expect(packs.listed()).toMatchObject({ manifest: { version: '2.0.0' }, enabled: true });
  });

  it('keeps the build that runs when the code of the other throws', async () => {
    const installed = await installPackFromLocal(packSource('1.0.0'));
    start();
    const previous = runningPack();
    const registration = registry.getPackRegistration(PACK_ID);
    const build = readPackBuild(installed.dir);
    const records = readInstalledPacks();
    using packs = await runPacks();
    expect(
      await packs.ask('install', { packSlug: packSource('2.0.0', { prologue: `throw new Error('refused');` }), sourceKind: 'local' }),
    ).toMatchObject(refused('refused'));
    expect(registry.getPackRegistration(PACK_ID)).toBe(registration);
    expect(runningPack()).toEqual(previous);
    expect(readPackBuild(installed.dir)).toEqual(build);
    expect(readInstalledPacks()).toEqual(records);
    expect(packs.ran()).not.toContain(false);
    expect(packs.told).toEqual([]);
    expect(registry.loadProblem(PACK_ID)).toBeUndefined();
  });

  it('keeps the files of a build whose initialization fails, which does not run', async () => {
    await installPackFromLocal(packSource('1.0.0'));
    start();
    const source = packSource('2.0.0', { definition: `onInit() { throw new Error('initialization refused'); },` });
    using packs = await runPacks();
    expect(await packs.ask('install', { packSlug: source, sourceKind: 'local' })).toMatchObject(
      refused(/^Reinstall Pack was installed, but .*initialization refused/),
    );
    expect(registry.getPackRegistration(PACK_ID)).toBeNull();
    expect(installedVersion()).toBe('2.0.0');
    expect(packs.ran().at(-1)).toBe(false);
    expect(packs.listed()).toMatchObject({
      manifest: { version: '2.0.0' },
      loadProblem: expect.stringContaining('initialization refused'),
    });
    expect(packs.told).toContain('PACK_CHANGED');
  });

  it('takes one install of a pack at a time, whatever source each comes from', async () => {
    const a = path.join(dataDir(), 'source-a');
    const b = path.join(dataDir(), 'source-b');
    fs.cpSync(packSource('2.0.0'), a, { recursive: true });
    fs.cpSync(packSource('3.0.0'), b, { recursive: true });
    using packs = await runPacks();
    const outcomes = await Promise.all([a, b, a].map((packSlug) => packs.ask('install', { packSlug, sourceKind: 'local' })));
    expect(outcomes).toEqual([placed('2.0.0'), busy, busy]);
    expect(runningPack()?.manifest.version).toBe('2.0.0');
    expect(installedVersion()).toBe('2.0.0');
  });

  it('refuses release bytes that are not the ones asked for, even when GitHub publishes their checksum', async () => {
    await installPackFromLocal(packSource('1.0.0'));
    start();
    await stubRelease(packSource('2.0.0'));
    using packs = await runPacks();
    expect(await packs.ask('install', { packSlug: 'fixture/pack@v2.0.0', sha256: '0'.repeat(64) })).toMatchObject(
      refused('Checksum mismatch'),
    );
    expect(installedVersion()).toBe('1.0.0');
    expect(packs.ran()).not.toContain(false);
  });
});

it.each([
  [undefined, 'fixture/pack@v1.0.0', 'fixture/pack@v1.0.0'],
  ['github', 'fixture/pack@v1.0.0', 'fixture/pack@v1.0.0'],
  [undefined, 'http-tools/pack', 'http-tools/pack'],
  ['github', 'https://example.test/release.tgz', undefined],
  ['url', 'https://example.test/release.tgz', undefined],
])('records where a pack installed by way of %s from %s gets its updates', async (sourceKind, packSlug, installedFrom) => {
  const sha256 = await stubRelease(packSource('1.0.0'));
  using packs = await runPacks();
  expect(await packs.ask('install', { packSlug, sourceKind, sha256 })).toEqual(placed('1.0.0'));
  expect(record()?.installedFrom).toBe(installedFrom);
});

describe('the installation record at publication', () => {
  const incumbent = {
    id: PACK_ID,
    enabled: false,
    installedAt: new Date(0).toISOString(),
    installedFrom: 'old/source',
    updatesWith: 'user' as const,
    availableVersion: '2.0.0',
    availableTag: 'v2.0.0',
    lastError: 'content failed',
  };
  const other = { id: 'other-pack', enabled: false, installedFrom: 'other/source' };

  async function request(operation: 'install' | 'replace' | 'update') {
    const source = packSource('2.0.0');
    if (operation === 'install') return { packSlug: source, sourceKind: 'local' };
    await stubRelease(source);
    if (operation === 'replace') return { packId: PACK_ID, packSlug: 'new/source' };
    return { packId: PACK_ID };
  }

  it.each(['install', 'replace', 'update'] as const)('is the final one of an %s before the build it replaces goes', async (operation) => {
    const { packsDir, installedPacksFile } = resolveAppEnvironment();
    await installPackFromLocal(packSource('1.0.0'));
    writeInstalledPacks([incumbent, other]);
    const args = await request(operation);
    using packs = await runPacks();
    const rename = fs.renameSync;
    let atRetirement: ReturnType<typeof readInstalledPacks> | undefined;
    vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      rename(from, to);
      if (path.basename(String(to)).startsWith(`.${PACK_ID}.retired-`)) {
        atRetirement = readInstalledPacks(installedPacksFile, { strict: true });
      }
    });
    syncBuiltinESMExports();
    expect(await packs.ask(operation, args)).toEqual(placed('2.0.0'));
    const expected = {
      id: PACK_ID,
      enabled: operation !== 'update',
      installedAt: incumbent.installedAt,
      updatesWith: 'user',
      ...(operation !== 'install' && { installedFrom: operation === 'update' ? 'old/source' : 'new/source' }),
    };
    // Only the successful content apply after publication can clear the previous error.
    const beforeApply = { ...expected, lastError: incumbent.lastError };
    expect(atRetirement).toEqual([beforeApply, other]);
    expect(recoverStagingDirs(packsDir)).toMatchObject({ restored: [], failed: [] });
    expect(installedVersion()).toBe('2.0.0');
    expect(readInstalledPacks()).toEqual([expected.enabled ? expected : beforeApply, other]);
    expect(registry.getPackRegistration(PACK_ID) !== null).toBe(expected.enabled);
  });

  it.each([
    ['install', 'rename'],
    ['replace', 'rename'],
    ['update', 'rename'],
    ['update', 'sync'],
  ] as const)('leaves the build that runs and its row when that of an %s fails at %s', async (operation, fault) => {
    const { packsDir, installedPacksFile } = resolveAppEnvironment();
    await installPackFromLocal(packSource('1.0.0'));
    start();
    const previous = runningPack();
    const rows = [{ ...incumbent, enabled: true }, other];
    writeInstalledPacks(rows);
    const args = await request(operation);
    using packs = await runPacks();
    const rename = fs.renameSync;
    const sync = fs.fsyncSync;
    let published = false;
    vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      if (
        to === installedPacksFile
        && !readInstalledPacks(String(from), { strict: true }).find((row) => row.id === PACK_ID)?.availableTag
      ) {
        if (fault === 'rename') throw new Error('cannot publish final row');
        published = true;
      }
      rename(from, to);
    });
    vi.spyOn(fs, 'fsyncSync').mockImplementation((fd) => {
      if (published && fs.fstatSync(fd).isDirectory()) {
        published = false;
        throw new Error('cannot sync final row');
      }
      sync(fd);
    });
    syncBuiltinESMExports();
    expect(await packs.ask(operation, args)).toMatchObject(refused("Couldn't save the list of installed packs"));
    expect(recoverStagingDirs(packsDir)).toMatchObject({ restored: [], failed: [] });
    expect(installedVersion()).toBe('1.0.0');
    expect(readInstalledPacks()).toHaveLength(rows.length);
    expect(readInstalledPacks()).toEqual(expect.arrayContaining(rows));
    expect(runningPack()).toEqual(previous);
    expect(packs.told).toEqual([]);
  });

  it.each(['install', 'replace', 'update', 'uninstall'] as const)(
    'stands after an %s whose journal could not be seen gone, which the asker is told',
    async (operation) => {
      const { packsDir } = resolveAppEnvironment();
      await installPackFromLocal(packSource('1.0.0'));
      writeInstalledPacks([{ ...incumbent, enabled: true, lastError: undefined }, other]);
      start();
      const args = operation === 'uninstall' ? { packId: PACK_ID } : await request(operation);
      using packs = await runPacks();
      const journal = path.join(packsDir, `.${PACK_ID}.placing.json`);
      const sync = fs.fsyncSync;
      let published = false;
      let failed = false;
      vi.spyOn(fs, 'fsyncSync').mockImplementation((fd) => {
        if (!failed && fs.fstatSync(fd).isDirectory()) {
          if (fs.existsSync(journal)) published = true;
          else if (published) {
            failed = true;
            throw new Error('journal directory sync refused');
          }
        }
        sync(fd);
      });
      syncBuiltinESMExports();
      expect(await packs.ask(operation, args)).toMatchObject(refused('journal directory sync refused'));
      expect(failed).toBe(true);
      expect(recoverStagingDirs(packsDir)).toMatchObject({ restored: [], failed: [] });
      const removed = operation === 'uninstall';
      expect(registry.getPackRegistration(PACK_ID) === null).toBe(removed);
      expect(packs.ran().at(-1)).toBe(!removed);
      if (removed) {
        expect(packs.listed()).toBeUndefined();
        expect(record()?.suppressAppInstall).toBe(true);
        expect(fs.existsSync(installedDir())).toBe(false);
      } else {
        expect(packs.listed()?.manifest?.version).toBe('2.0.0');
        expect(installedVersion()).toBe('2.0.0');
        expect(record()?.availableTag).toBeUndefined();
        expect(packs.told).toContain('RELOAD_PACK');
      }
    },
  );
});

describe('a pack the app ships', () => {
  const advertise = () => {
    const input = readAppPackSources(dataDir());
    registry.catalog.setAppPackSources(input);
    return input.sources[0];
  };
  const ownDefault = async (enabled = true) => {
    await restoreShippedPack(PACK_ID, packSource('1.0.0'), resolveAppEnvironment().packsDir, {
      installedPacksFile: resolveAppEnvironment().installedPacksFile,
    });
    if (enabled) start();
    else savePackEnabled(PACK_ID, false);
  };

  it.each(['absent', 'disabled', 'activation-failed', 'invalid-source'])(
    'is replaced by an install of its id only when the user says so: %s',
    async (kind) => {
      const dir = packSource('1.0.0');
      const absent = kind === 'absent' || kind === 'invalid-source';
      if (!absent) await installPackFromLocal(dir);
      if (kind === 'disabled') savePackEnabled(PACK_ID, false);
      if (kind === 'activation-failed') registry.recordLoadProblem(PACK_ID, 'runtime refused');
      if (kind === 'invalid-source') fs.rmSync(path.join(dir, 'dist', PACK_LAYOUT.runtimeEntry));
      advertise();
      using packs = await runPacks();
      expect(await packs.ask('install', { packSlug: packSource('2.0.0'), sourceKind: 'local' })).toMatchObject(refused('comes with apack'));
      expect(packs.told).toEqual([]);
      if (absent) expect(fs.existsSync(installedDir())).toBe(false);
      else expect(installedVersion()).toBe('1.0.0');
    },
  );

  it('keeps its declarations while it is disabled, and is not installed again once it is removed', async () => {
    await ownDefault();
    using packs = await runPacks();
    expect(await packs.ask('toggleEnabled', { packId: PACK_ID })).toEqual({ ok: true, value: { enabled: false } });
    expect(record()?.enabled).toBe(false);
    expect(registry.catalog.get(PACK_ID)?.enabled).toBe(false);
    expect(registry.getPackRegistration(PACK_ID)).toBeNull();
    expect(fs.existsSync(installedDir())).toBe(true);
    expect(packs.listed()).toMatchObject({ enabled: false, manifest: { version: '1.0.0' } });
    expect(await packs.ask('uninstall', { packId: PACK_ID })).toEqual({ ok: true, value: undefined });
    expect(fs.existsSync(installedDir())).toBe(false);
    expect(record()?.suppressAppInstall).toBe(true);
    expect(registry.catalog.get(PACK_ID)).toBeUndefined();
    expect(packs.listed()).toBeUndefined();
  });

  it('is restored where it is missing, replaced with the user’s fork, and restored again', async () => {
    fs.renameSync(packSource('1.0.0'), path.join(dataDir(), 'app-default'));
    const { sourceRevision } = advertise();
    using packs = await runPacks();
    expect(await packs.ask('restore', { packId: PACK_ID, sourceRevision })).toEqual(placed('1.0.0'));
    expect(record()).toMatchObject({ updatesWith: 'app', enabled: true });
    const initialRevision = runningPack()!.registrationId;
    expect(await packs.ask('replace', { packId: PACK_ID, packSlug: packSource('2.0.0'), sourceKind: 'local' })).toEqual(placed('2.0.0'));
    expect(record()?.updatesWith).toBe('user');
    expect(runningPack()!.registrationId).not.toBe(initialRevision);
    expect(installedVersion()).toBe('2.0.0');
    expect(await packs.ask('restore', { packId: PACK_ID, sourceRevision })).toEqual(placed('1.0.0'));
    expect(record()).toMatchObject({ updatesWith: 'app', enabled: true });
    expect(installedVersion()).toBe('1.0.0');
  });

  it('is left as it is by a restore of a version the user was not shown, and by a replacement that is another pack', async () => {
    await installPackFromLocal(packSource('1.0.0'));
    const { sourceRevision } = advertise();
    start();
    const before = runningPack();
    const records = readInstalledPacks();
    using packs = await runPacks();
    expect(await packs.ask('restore', { packId: PACK_ID, sourceRevision: '0'.repeat(64) })).toMatchObject(
      refused('has changed. Try again.'),
    );
    const packSlug = packSource('2.0.0', { id: 'other-pack' });
    expect(await packs.ask('replace', { packId: PACK_ID, packSlug, sourceKind: 'local' })).toMatchObject(
      refused('This is the pack "other-pack"'),
    );
    expect(runningPack()).toEqual(before);
    expect(readInstalledPacks()).toEqual(records);
    expect(registry.catalog.getSnapshot().appPackSources.sources[0].sourceRevision).toBe(sourceRevision);
    expect(installedVersion()).toBe('1.0.0');
  });

  it.each([true, false])('is updated to the version the app ships now, staying enabled: %s', async (enabled) => {
    await ownDefault(enabled);
    const marker = path.join(dataDir(), 'activated');
    packSource('2.0.0', {
      prologue: enabled
        ? ''
        : `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'activated'); throw new Error('Disabled update executed');`,
    });
    const { sourceRevision } = advertise();
    using packs = await runPacks();
    expect((await packs.readAgain())?.appUpdate).toMatchObject({ sourceRevision });
    expect(await packs.ask('updateFromApp', { packId: PACK_ID, sourceRevision })).toEqual(placed('2.0.0'));
    expect(record()).toMatchObject({ enabled, updatesWith: 'app', shippedRevision: sourceRevision });
    expect(installedVersion()).toBe('2.0.0');
    expect(registry.catalog.get(PACK_ID)?.enabled).toBe(enabled);
    expect(packs.ran().at(-1)).toBe(enabled);
    expect(fs.existsSync(marker)).toBe(false);
    expect(packs.listed()).toMatchObject({ enabled, manifest: { version: '2.0.0' } });
    expect(packs.listed()).not.toHaveProperty('appUpdate');
  });

  it('is offered a changed build of the version it is at, which the user’s own fork is not', async () => {
    await ownDefault(false);
    const dir = packSource('1.0.0');
    fs.appendFileSync(path.join(dir, 'dist', PACK_LAYOUT.runtimeEntry), '\n// new app build');
    reseal(path.join(dir, 'dist'));
    const { sourceRevision } = advertise();
    using packs = await runPacks();
    expect((await packs.readAgain())?.appUpdate).toMatchObject({ version: '1.0.0', sourceRevision });
    await installPackFromLocal(dir, undefined, { installedPacksFile: resolveAppEnvironment().installedPacksFile });
    const forked = await packs.readAgain();
    expect(forked?.updatesWith).toBe('user');
    expect(forked).not.toHaveProperty('appUpdate');
    expect(await packs.ask('updateFromApp', { packId: PACK_ID, sourceRevision })).toMatchObject(refused("isn't updated with apack"));
    expect(record()?.updatesWith).toBe('user');
  });

  it('is listed with what is wrong with the version the app ships, and is never updated from anywhere else', async () => {
    await ownDefault(false);
    writeInstalledPacks(readInstalledPacks().map((row) => ({ ...row, installedFrom: 'acme/pack', availableVersion: '9.0.0' })));
    fs.rmSync(path.join(packSource('2.0.0'), 'dist', PACK_LAYOUT.runtimeEntry));
    advertise();
    const fetch = vi.fn(() => {
      throw new Error('No remote fetch permitted');
    });
    vi.stubGlobal('fetch', fetch);
    using packs = await runPacks();
    const listed = await packs.readAgain();
    expect(listed?.appSourceProblem).toContain('not built');
    expect(listed).not.toHaveProperty('appUpdate');
    expect(listed).not.toHaveProperty('availableVersion');
    expect(await packs.ask('update', { packId: PACK_ID })).toMatchObject(refused('is updated with apack'));
    expect(fetch).not.toHaveBeenCalled();
    const restored = await packs.ask('restore', { packId: PACK_ID, sourceRevision: '0'.repeat(64) });
    expect(restored).toMatchObject(refused(`The version of "${PACK_ID}" that comes with apack can't be used: `));
    expect(restored).toMatchObject(refused('not built'));
    expect(installedVersion()).toBe('1.0.0');
  });

  it('can’t be restored once the app has no version of it', async () => {
    await ownDefault();
    using packs = await runPacks();
    const restored = await packs.ask('restore', { packId: PACK_ID, sourceRevision: '0'.repeat(64) });
    expect(restored).toMatchObject(refused(`"${PACK_ID}" doesn't come with this version of apack`));
    expect(installedVersion()).toBe('1.0.0');
  });

  it('is left as it is by an update to a version the user was not shown', async () => {
    await ownDefault();
    packSource('2.0.0');
    advertise();
    const before = readPackBuild(installedDir()).revision;
    const runtime = runningPack();
    const records = readInstalledPacks();
    using packs = await runPacks();
    expect(await packs.ask('updateFromApp', { packId: PACK_ID, sourceRevision: '0'.repeat(64) })).toMatchObject(
      refused('has changed. Try again.'),
    );
    expect(readPackBuild(installedDir()).revision).toBe(before);
    expect(runningPack()).toEqual(runtime);
    expect(readInstalledPacks()).toEqual(records);
  });
});

describe('updating a pack from its releases', () => {
  it('leaves the pack running throughout a download that is refused', async () => {
    await installFrom('acme/pack');
    start();
    const previous = runningPack();
    const records = readInstalledPacks();
    let respond!: (response: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            respond = resolve;
          }),
      ),
    );
    using packs = await runPacks();
    const update = packs.ask('update', { packId: PACK_ID });
    await vi.waitFor(() => expect(respond).toBeTypeOf('function'));
    expect(runningPack()).toEqual(previous);
    respond(new Response('missing', { status: 404 }));
    expect(await update).toMatchObject(refused(''));
    expect(runningPack()).toEqual(previous);
    expect(readInstalledPacks()).toEqual(records);
    expect(packs.told).toEqual([]);
    expect(packs.ran()).not.toContain(false);
  });

  it('puts a new build in place of a disabled one without running it', async () => {
    await installFrom('acme/pack');
    savePackEnabled(PACK_ID, false);
    registry.refreshCatalog();
    await stubRelease(packSource('2.0.0'));
    using packs = await runPacks();
    expect(await packs.ask('update', { packId: PACK_ID })).toEqual(placed('2.0.0'));
    expect(registry.getPackRegistration(PACK_ID)).toBeNull();
    expect(record()?.enabled).toBe(false);
    expect(packs.listed()).toMatchObject({ enabled: false, manifest: { version: '2.0.0' } });
    expect(packs.ran()).not.toContain(true);
  });

  // An update takes whatever the release holds, which its source decides and the app doesn't. A shipped pack gets no
  // refusal of its own: it is installed like any other
  it.each(['shipped-pack', 'other-pack'])('is refused when the release holds %s, and the pack keeps running', async (releaseId) => {
    using shipped = new DisposableStack();
    if (releaseId === 'shipped-pack') {
      registry.registerPack(testPack({ id: releaseId }));
      shipped.defer(() => registry.unregisterPack(releaseId));
    }
    await installFrom('acme/reinstall-pack');
    start();
    await stubRelease(packSource('2.0.0', { id: releaseId }));
    const previous = runningPack();
    using packs = await runPacks();

    expect(await packs.ask('update', { packId: PACK_ID })).toMatchObject(refused(`contains the pack "${releaseId}", not "${PACK_ID}"`));

    expect(runningPack()).toEqual(previous);
    expect(packs.told).toEqual([]);
    expect(fs.existsSync(installedDir(releaseId))).toBe(false);
    expect(installedVersion()).toBe('1.0.0');
  });

  it('is offered once a check finds a newer release, and two windows that ask at once cause one check', async () => {
    await installFrom('acme/pack');
    const fetch = vi.fn(async () => new Response(JSON.stringify([{ tag_name: 'v1.1.0' }]), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    using packs = await runPacks();
    await Promise.all([packs.ask('checkForUpdates'), packs.ask('checkForUpdates')]);
    expect(packs.listed()?.availableVersion).toBe('1.1.0');
    expect(fetch.mock.calls.filter(([url]: unknown[]) => String(url).includes('/releases?'))).toHaveLength(1);
  });
});

// A write that fails is only a log line by default, and the app then disagrees with the user until the
// next boot puts the pack back the way it was. The decision that was lost is what has to be said.
describe('a decision that could not be saved', () => {
  it('is not guessed at when what was decided before cannot be read', async () => {
    await installPackFromLocal(packSource('1.0.0'));
    const { installedPacksFile } = resolveAppEnvironment();
    const rows = [
      { id: PACK_ID, enabled: false },
      { id: 'other-pack', enabled: false, installedFrom: 'other/pack' },
    ];
    writeInstalledPacks(rows);
    registry.refreshCatalog();
    using packs = await runPacks();
    const read = fs.readFileSync;
    let fail = true;
    vi.spyOn(fs, 'readFileSync').mockImplementation((file, options) => {
      if (file === installedPacksFile && fail) {
        fail = false;
        throw Object.assign(new Error('failed to read preferences'), { code: 'EIO' });
      }
      return read(file, options);
    });
    syncBuiltinESMExports();
    expect(await packs.ask('toggleEnabled', { packId: PACK_ID })).toMatchObject(refused('failed to read preferences'));
    expect(readInstalledPacks()).toEqual(rows);
    expect(registry.getPackRegistration(PACK_ID)).toBeNull();
    expect(packs.told).toEqual([]);
  });

  it('is not made of a pack whose replacement was interrupted', async () => {
    await installPackFromLocal(packSource('1.0.0'));
    const rows = [{ id: PACK_ID, enabled: true, installedFrom: 'a/pack' }];
    writeInstalledPacks(rows);
    fs.writeFileSync(path.join(resolveAppEnvironment().packsDir, `.${PACK_ID}.placing.json`), '{');
    using packs = await runPacks();
    expect(await packs.ask('toggleEnabled', { packId: PACK_ID })).toMatchObject(refused('interrupted'));
    expect(readInstalledPacks()).toEqual(rows);
    expect(packs.told).toEqual([]);
  });

  it.each([true, false])('takes effect (enabled: %s) when only its lasting is in doubt, which the asker is told', async (enabled) => {
    await installPackFromLocal(packSource('1.0.0'));
    writeInstalledPacks([{ id: PACK_ID, enabled: !enabled }]);
    if (!enabled) start();
    registry.refreshCatalog();
    using packs = await runPacks();
    const sync = fs.fsyncSync;
    let fail = true;
    vi.spyOn(fs, 'fsyncSync').mockImplementation((fd) => {
      if (fail && fs.fstatSync(fd).isDirectory()) {
        fail = false;
        throw new Error('directory sync refused');
      }
      sync(fd);
    });
    syncBuiltinESMExports();
    expect(await packs.ask('toggleEnabled', { packId: PACK_ID })).toMatchObject(refused(/may not survive/));
    expect(readInstalledPacks()).toEqual([{ id: PACK_ID, enabled }]);
    expect(registry.getPackRegistration(PACK_ID) !== null).toBe(enabled);
    expect(packs.listed()?.enabled).toBe(enabled);
    expect(packs.ran().at(-1)).toBe(enabled);
  });

  it('is said to be lost, the pack running as it did', async () => {
    await installPackFromLocal(packSource('1.0.0'));
    start();
    using packs = await runPacks();
    const { installedPacksFile } = resolveAppEnvironment();
    const rename = fs.renameSync;
    vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      if (to === installedPacksFile) throw new Error('rename refused');
      rename(from, to);
    });
    syncBuiltinESMExports();

    expect(await packs.ask('toggleEnabled', { packId: PACK_ID })).toMatchObject(refused(`"${PACK_ID}" is still turned on`));

    expect(packs.ran()).not.toContain(false);
    expect(packs.listed()?.enabled).toBe(true);
    expect(packs.told).toEqual([]);
  });

  it('starts nothing an install put in place when the preferences cannot be read', async () => {
    const source = packSource('1.0.0');
    fs.mkdirSync(resolveAppEnvironment().installedPacksFile, { recursive: true });
    using packs = await runPacks();
    expect(await packs.ask('install', { packSlug: source, sourceKind: 'local' })).toMatchObject(refused(''));
    expect(packs.ran()).not.toContain(true);
    expect(registry.getPackRegistration(PACK_ID)).toBeNull();
  });
});

describe('a pack that opens what another opens', () => {
  /** A pack whose page opens rows of `type`, and whose code leaves a file where it ran */
  const opening = (type: string, version = '1.0.0', id = PACK_ID) =>
    packSource(version, {
      id,
      definition: `features: { view: defineFeature({
        description: 'Opens things',
        surface: { label: 'Things', icon: 'File', page: './page.vue', opens: ['${type}'] },
      }) },`,
      prologue: `require('node:fs').writeFileSync(${JSON.stringify(path.join(dataDir(), `ran-${id}`))}, '${version}');`,
    });
  const ran = (id = PACK_ID) => {
    const file = path.join(dataDir(), `ran-${id}`);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
  };
  const taken = refused(/Document.*incumbent\/view.*reinstall-pack\/view/);

  it('is not enabled: nothing is saved, and none of its code runs', async () => {
    await installPackFromLocal(opening('Document', '1.0.0', 'incumbent'));
    await installPackFromLocal(opening('Document'));
    savePackEnabled(PACK_ID, false);
    using packs = await runPacks();
    registry.refreshCatalog(resolveAppEnvironment().packsDir);
    const before = registry.catalog.getSnapshot();
    expect(await packs.ask('toggleEnabled', { packId: PACK_ID })).toMatchObject(taken);
    expect(record()?.enabled).toBe(false);
    expect(registry.catalog.getSnapshot()).toBe(before);
    expect(registry.getPackRegistration(PACK_ID)).toBeNull();
    expect(ran()).toBeUndefined();
    expect(packs.listed()?.enabled).toBe(false);
  });

  it('is not put in place of the build that runs', async () => {
    await installPackFromLocal(opening('Document', '1.0.0', 'incumbent'));
    await installPackFromLocal(opening('Memo'));
    start();
    using packs = await runPacks();
    registry.refreshCatalog(resolveAppEnvironment().packsDir);
    expect(await packs.ask('install', { packSlug: opening('Document', '2.0.0'), sourceKind: 'local' })).toMatchObject(taken);
    expect(installedVersion()).toBe('1.0.0');
    expect(ran()).toBe('1.0.0');
    expect(packs.ran()).not.toContain(false);
    expect(packs.listed()?.manifest?.version).toBe('1.0.0');
  });
});

describe('taking a pack off', () => {
  it('records that the user removed it', async () => {
    await installFrom('acme/reinstall-pack');
    using packs = await runPacks();
    expect(await packs.ask('uninstall', { packId: PACK_ID })).toEqual({ ok: true, value: undefined });
    expect(readInstalledPacks()).toEqual([{ id: PACK_ID, enabled: true, suppressAppInstall: true }]);
  });

  it('leaves it running and listed when its files cannot be moved', async () => {
    await installPackFromLocal(packSource('1.0.0'));
    start();
    const accepted = runningPack();
    using packs = await runPacks();
    // Making the child read-only need not prevent a rename within its writable parent.
    const dir = installedDir();
    const rename = fs.renameSync;
    vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      if (from === dir) throw new Error('cannot move the installed pack');
      rename(from, to);
    });
    syncBuiltinESMExports();
    expect(await packs.ask('uninstall', { packId: PACK_ID })).toMatchObject(refused('cannot move the installed pack'));
    expect(runningPack()).toEqual(accepted);
    expect(packs.ran()).not.toContain(false);
    expect(packs.listed()).toBeDefined();
  });

  it('takes one whose installation cannot be read', async () => {
    fs.mkdirSync(installedDir(), { recursive: true });
    fs.writeFileSync(path.join(installedDir(), PACK_LAYOUT.manifest), '{');
    using packs = await runPacks();
    expect(await packs.ask('uninstall', { packId: PACK_ID })).toEqual({ ok: true, value: undefined });
    expect(fs.existsSync(installedDir())).toBe(false);
  });

  // The id names the directory that is deleted, recursively
  it.each(['..', '', 'a/../..', 'not-installed'])('is refused before anything stops or is deleted for %j', async (packId) => {
    await installPackFromLocal(packSource('1.0.0'));
    using packs = await runPacks();
    expect(await packs.ask('uninstall', { packId })).toMatchObject(refused(`"${packId}" isn't installed`));
    expect(packs.told).toEqual([]);
    expect(fs.existsSync(path.join(installedDir(), 'apack.json'))).toBe(true);
  });

  it('is refused for the app itself', async () => {
    using packs = await runPacks();
    expect(await packs.ask('uninstall', { packId: 'host' })).toMatchObject(refused('part of apack'));
    expect(await packs.ask('toggleEnabled', { packId: 'host' })).toMatchObject(refused('part of apack'));
    expect(packs.told).toEqual([]);
  });

  // What the app has done to a pack's data outlives the pack's directory, because the data does: an uninstall removes
  // packs/<id> and nothing in the database. Running a reinstalled pack's migrations again over rows they have already
  // moved is the failure this avoids.
  it('keeps which of its content was applied and which version its data is at', async () => {
    resetTestData();
    appState.update({ packVersions: { [PACK_ID]: '1.0.0' } });
    appliedContent.record(PACK_ID, { revision: 'the-revision', wrote: new Map([['k', { parts: {} }]]) });
    await installPackFromLocal(packSource('1.0.0'));
    using packs = await runPacks();
    expect(await packs.ask('uninstall', { packId: PACK_ID })).toEqual({ ok: true, value: undefined });
    expect(appliedContent.get(PACK_ID)).toEqual({ revision: 'the-revision', failed: false, items: { k: { parts: {} } } });
    expect(appState.get().packVersions[PACK_ID]).toBe('1.0.0');
  });

  it("drops what was recorded about packs boot doesn't find, so rows don't pile up", () => {
    writeInstalledPacks(['gone-pack', 'here-pack'].map((id) => ({ id, enabled: true, installedFrom: `acme/${id}` })));
    forgetPacksExcept(new Set(['here-pack']));
    expect(readInstalledPacks()).toMatchObject([{ id: 'here-pack' }]);
  });
});

// Unchanged content gets no second apply. The installation row must retain its last error so
// activationProblem can still explain the failure.
describe('installing a pack whose content cannot be applied', () => {
  beforeEach(() => resetTestData());

  it('says so, and says so again for the same build, whose content is not applied twice', async () => {
    const source = packSource('1.0.0', { failsImport: true });
    using packs = await runPacks();
    const install = () => packs.ask('install', { packSlug: source, sourceKind: 'local' });
    expect(await install()).toMatchObject(refused("Reinstall Pack was installed, but its content couldn't be applied"));
    expect(record()?.lastError).toBeTruthy();
    expect(await install()).toMatchObject(refused("Reinstall Pack was installed, but its content couldn't be applied"));
    expect(record()?.lastError, 'the only sign that the data was never written').toBeTruthy();
  });

  it('says so when why could not be saved', async () => {
    const { installedPacksFile } = resolveAppEnvironment();
    const source = packSource('1.0.0', { failsImport: true });
    using packs = await runPacks();
    const read = fs.readFileSync;
    let failed = false;
    vi.spyOn(fs, 'readFileSync').mockImplementation((file, options) => {
      if (file === installedPacksFile && !failed && appliedContent.get(PACK_ID).failed) {
        failed = true;
        throw Object.assign(new Error('cannot read to save apply outcome'), { code: 'EIO' });
      }
      return read(file, options);
    });
    syncBuiltinESMExports();
    const install = () => packs.ask('install', { packSlug: source, sourceKind: 'local' });
    expect(await install()).toMatchObject(refused("content couldn't be applied"));
    expect(failed).toBe(true);
    expect(record()?.lastError).toBeUndefined();
    expect(await install()).toMatchObject(refused("content couldn't be applied"));
  });
});

it.each(['toggleEnabled', 'uninstall'] as const)(
  '%s stands when the packs directory cannot be read again, which is reported',
  async (name) => {
    await installPackFromLocal(packSource('1.0.0'));
    start();
    using packs = await runPacks();
    vi.spyOn(registry, 'refreshCatalog').mockImplementation(() => {
      throw new Error('Refresh refused');
    });
    takeSystemErrors();
    expect(await packs.ask(name, { packId: PACK_ID })).toMatchObject({ ok: true });
    expect(registry.getPackRegistration(PACK_ID)).toBeNull();
    expect(packs.ran().at(-1)).toBe(false);
    expect(new Set(takeSystemErrors().map((error) => error.message))).toEqual(new Set(['Refresh refused']));
  },
);

describe('the claim on a pack', () => {
  /** Whether a claim is free now, taking nothing */
  const isFree = () => {
    using claim = registry.claimPackOperation(PACK_ID);
    return claim !== null;
  };
  const withSystem = {
    definition: `features: {
      widget: defineFeature({ description: 'Widget', system: state()({ data: {}, on: { PING: () => undefined } }) }),
    },`,
  };
  const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

  it.each(['toggleEnabled', 'uninstall'] as const)('is held until the pack’s systems have stopped after %s', async (name) => {
    await installPackFromLocal(packSource('1.0.0', withSystem));
    start();
    using packs = await runPacks({ deferStops: true });
    const asked = packs.ask(name, { packId: PACK_ID });
    await vi.waitFor(() => expect(packs.stops).toHaveLength(1));
    await settled();
    // The pack is still registered until its systems have stopped, so another operation may not start on it yet
    expect(registry.getPackRegistration(PACK_ID)).not.toBeNull();
    expect(isFree()).toBe(false);
    expect(packs.ran()).not.toContain(false);
    // What the user chose shows at once
    if (name === 'toggleEnabled') expect(packs.listed()?.enabled).toBe(false);
    packs.stops.splice(0).forEach((finish) => finish());
    expect(await asked).toMatchObject({ ok: true });
    expect(isFree()).toBe(true);
    expect(registry.getPackRegistration(PACK_ID)).toBeNull();
    expect(packs.ran().at(-1)).toBe(false);
  });

  it('turns a pack back on when that is asked while turning it off is not done', async () => {
    await installPackFromLocal(packSource('1.0.0', withSystem));
    start();
    using packs = await runPacks({ deferStops: true });
    const off = packs.ask('toggleEnabled', { packId: PACK_ID });
    await vi.waitFor(() => expect(packs.stops).toHaveLength(1));
    const on = packs.ask('toggleEnabled', { packId: PACK_ID });
    await settled();
    expect(record()?.enabled).toBe(false);
    packs.stops.splice(0).forEach((finish) => finish());
    expect(await Promise.all([off, on])).toEqual([
      { ok: true, value: { enabled: false } },
      { ok: true, value: { enabled: true } },
    ]);
    expect(record()?.enabled).toBe(true);
    expect(packs.ran().at(-1)).toBe(true);
  });

  it('leaves a pack off when whoever asked to turn it on again has gone before it was off', async () => {
    await installPackFromLocal(packSource('1.0.0', withSystem));
    start();
    using packs = await runPacks({ deferStops: true });
    const off = packs.ask('toggleEnabled', { packId: PACK_ID });
    await vi.waitFor(() => expect(packs.stops).toHaveLength(1));
    const asker = new AbortController();
    void packs.ask('toggleEnabled', { packId: PACK_ID }, { signal: asker.signal });
    await settled();
    asker.abort();
    packs.stops.splice(0).forEach((finish) => finish());
    expect(await off).toEqual({ ok: true, value: { enabled: false } });
    await settled();
    expect(record()?.enabled).toBe(false);
    expect(registry.getPackRegistration(PACK_ID)).toBeNull();
  });

  it('is let go once an install is done, whose asker had gone', async () => {
    using packs = await runPacks();
    const asker = new AbortController();
    void packs.ask('install', { packSlug: packSource('1.0.0', withSystem), sourceKind: 'local' }, { signal: asker.signal });
    asker.abort();
    await vi.waitFor(() => expect(packs.listed()).toMatchObject({ enabled: true, manifest: { version: '1.0.0' } }));
    expect(packs.ran().at(-1)).toBe(true);
    await vi.waitFor(() => expect(isFree()).toBe(true));
  });

  it.each(['toggleEnabled', 'uninstall', 'update'] as const)('held by something else refuses %s as busy', async (name) => {
    // An update needs a source to update from before it asks for the claim
    await installFrom('owner/repo');
    using packs = await runPacks();
    using claim = registry.claimPackOperation(PACK_ID);
    expect(claim).not.toBeNull();
    expect(await packs.ask(name, { packId: PACK_ID })).toEqual(busy);
    expect(record()?.enabled).toBe(true);
    expect(packs.told).toEqual([]);
  });
});

describe('what `apack pack dev` asks', () => {
  it('is refused outside development', async () => {
    using packs = await runPacks();
    const packSlug = packSource('1.0.0');
    process.env.APACK_ENV = 'production';
    const forbidden = { ok: false, failure: { kind: 'forbidden' } };
    expect(await packs.ask('devReload', { packId: PACK_ID })).toMatchObject(forbidden);
    expect(await packs.ask('devInstall', { root: packSlug })).toMatchObject(forbidden);
    expect(packs.told).toEqual([]);
  });

  it('installs and reloads a pack, unless something else holds it', async () => {
    using packs = await runPacks();
    expect(await packs.ask('devInstall', { root: packSource('1.0.0') })).toEqual({ ok: true, value: { packId: PACK_ID } });
    expect(packs.ran().at(-1)).toBe(true);
    const installed = runningPack()!.registrationId;

    // What a rebuild leaves in the installed pack's directory
    await installPackFromLocal(packSource('2.0.0'));
    expect(await packs.ask('devReload', { packId: PACK_ID })).toEqual({ ok: true, value: undefined });
    expect(runningPack()!.registrationId).not.toBe(installed);
    expect(packs.listed()?.manifest?.version).toBe('2.0.0');

    using claim = registry.claimPackOperation(PACK_ID);
    expect(claim).not.toBeNull();
    expect(await packs.ask('devReload', { packId: PACK_ID })).toEqual(busy);
    expect(await packs.ask('devInstall', { root: packSource('3.0.0') })).toEqual(busy);
    expect(installedVersion()).toBe('2.0.0');
  });
});

it('lets a pack’s systems talk to a window once it has loaded the frontend of the build that runs', async () => {
  await installPackFromLocal(packSource('1.0.0'));
  start();
  using packs = await runPacks();
  const { registrationId } = runningPack()!;
  expect(await packs.ask('clientReady', { packId: PACK_ID, registrationId: 'a build that is gone' })).toMatchObject(refused('unavailable'));
  expect(packs.told).toEqual([]);
  expect(await packs.ask('clientReady', { packId: PACK_ID, registrationId })).toEqual({ ok: true, value: undefined });
  expect(packs.told).toEqual(['PACK_CLIENT_CONNECTED']);
});

/**
 * **An import is write-only, which is what makes it an import and not an apply.** It reads nothing of what
 * the last apply wrote — so no verdict here can be reached from it — and it records what it wrote, because
 * an import that rewrote entities and recorded nothing would leave the applied content describing the
 * version before it, which the next boot's apply would read as the user's edits.
 */
describe('importing a pack’s content', () => {
  /** A compiled directory the real generic applier can read, with a memo under each name */
  function compiledMemos(names = ['Intro']): string {
    const dir = path.join(dataDir(), 'compiled');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'content.json'),
      JSON.stringify({
        version: 1,
        packId: PACK_ID,
        entries: [{ key: 'memos', count: names.length, identity: ['name'], items: names.map((key) => ({ key })) }],
      }),
    );
    fs.writeFileSync(
      path.join(dir, 'memos.content.json'),
      JSON.stringify({ records: names.map((name) => ({ entity: 'Memo', name, body: 'Hello', contentHash: `${name}-v1` })) }),
    );
    return dir;
  }

  beforeEach(() => {
    resetTestData();
    startTestRuntime({ entityTypes: ['Memo'] });
    testPacks.appliers.set(PACK_ID, [createFormatApplier({ key: 'memos', entities: ['Memo'], identity: ['name'] })]);
  });
  afterEach(() => {
    testPacks.appliers.delete(PACK_ID);
  });

  it('records what it wrote and leaves the revision where it is', async () => {
    appliedContent.record(PACK_ID, { revision: 'the-revision', wrote: new Map() });
    using packs = await runPacks();
    const importMemos = () => packs.ask('importContent', { directory: compiledMemos(), mode: 'replace-on-collision' });
    expect(await importMemos()).toMatchObject({ ok: true, value: { result: { memos: {} }, errors: [] } });
    expect(packs.told).toEqual(['PACK_CHANGED']);

    const content = appliedContent.get(PACK_ID);
    expect(Object.values(content.items), 'the item the import wrote, with a part per field').toEqual([
      { entityType: 'Memo', contentHash: 'Intro-v1', parts: { body: expect.any(String), name: expect.any(String) } },
    ]);
    expect(content.revision, 'asking for the data again is not a change to what the pack declares').toBe('the-revision');

    // **And the record it wrote is not one it reads.** The user destroys the entity and asks for the pack's content
    // back: an apply would read the entry it just wrote and leave the deletion alone, which is exactly not what was
    // asked for.
    const memos = () => untypedQuery('Memo').pickAll();
    untypedWrite(memos()[0]!.id).destroy();
    expect(memos(), 'a destroyed entity leaves nothing behind, which is the premise').toEqual([]);
    await importMemos();
    expect(memos(), 'the content the user asked for').toHaveLength(1);
  });

  it('takes what was chosen of it, and leaves what is there when that is to be kept', async () => {
    using packs = await runPacks();
    const directory = compiledMemos(['Intro', 'Outro']);
    const importIntro = (mode?: 'keep-existing') => packs.ask('importContent', { directory, include: { memos: ['Intro'] }, mode });
    expect(await importIntro()).toMatchObject({ value: { result: { memos: { created: 1, updated: 0, skipped: 0 } }, errors: [] } });
    expect(await importIntro('keep-existing')).toMatchObject({ value: { result: { memos: { created: 0, updated: 0, skipped: 1 } } } });
    expect(untypedQuery('Memo').pickAll()).toMatchObject([{ name: 'Intro' }]);
  });

  describe('over what the user made of it', () => {
    const NAMES = ['Changed', 'Own', 'Trashed'];
    const body = (name: string) => ({ name, body: 'Hello' });
    const found = () => untypedQuery.withTrashed('Memo').orderBy('name').pickAll();

    /** One of the pack's memos that they changed, one that they threw away, and a memo of their own with the name of a third */
    async function asTheyHaveThem(packs: Awaited<ReturnType<typeof runPacks>>): Promise<string> {
      const directory = compiledMemos(NAMES);
      await packs.ask('importContent', { directory, include: { memos: ['Changed', 'Trashed'] } });
      const [changed, trashed] = found();
      transact(() => {
        untypedWrite(changed!.id).set('body', 'mine');
        untypedWrite(trashed!.id).trash();
        untypedCreate('Memo', { name: 'Own', body: 'mine' });
      });
      return directory;
    }

    it.each(['replace-on-collision', undefined] as const)(
      'replaces all of it, although it came from the same version: %s',
      async (mode) => {
        using packs = await runPacks();
        const directory = await asTheyHaveThem(packs);
        expect(await packs.ask('importContent', { directory, mode })).toMatchObject({
          value: { result: { memos: { created: 0, updated: 3, skipped: 0 } }, errors: [] },
        });
        expect(found()).toMatchObject(NAMES.map(body));
        expect(untypedQuery('Memo').count(), 'none is left in the trash').toBe(3);
      },
    );

    it('leaves all of it when what is there is to be kept', async () => {
      using packs = await runPacks();
      const directory = await asTheyHaveThem(packs);
      const before = found();
      expect(await packs.ask('importContent', { directory, mode: 'keep-existing' })).toMatchObject({
        value: { result: { memos: { created: 0, updated: 0, skipped: 3 } }, errors: [] },
      });
      expect(found()).toEqual(before);
    });
  });

  it('is shown before it is imported, and refused of a folder that holds none', async () => {
    using packs = await runPacks();
    const directory = compiledMemos();
    expect(await packs.ask('previewContent', { directory })).toEqual({
      ok: true,
      value: { directory, packId: PACK_ID, content: { memos: [{ key: 'Intro' }] }, unavailable: [] },
    });
    expect(await packs.ask('previewContent', { directory: dataDir() })).toMatchObject(
      refused("Choose the runtime/content folder of a pack's build."),
    );
    expect(await packs.ask('importContent', { directory: dataDir() })).toMatchObject(
      refused("Choose the runtime/content folder of a pack's build."),
    );
    expect(packs.told).toEqual([]);
  });
});

/**
 * **The three answers a user gives to one content item**, which are the only requests in the app that write
 * a pack's content over what the user has made of it, or remove it.
 *
 * The fixture has two entries rather than one because the thing most worth holding here is what a request
 * about *one* item does to everything else, which nothing could say with a single entry.
 */
describe('a user answering for one of a pack’s content items', () => {
  const CONTENT_PACK = 'content-pack';
  const SNIPPET_KEY = `${CONTENT_PACK}:pack-snippets/${encodeURIComponent(JSON.stringify(['PackSnippet', 'Echo']))}`;
  const PROMPT_KEY = `${CONTENT_PACK}:pack-prompts/${encodeURIComponent(JSON.stringify(['PackPrompt', 'Greet']))}`;

  const row = entity({ label: text(), description: text() });
  const offered = (path: `./${string}`, type: string) =>
    ({ path, onUserEdit: 'offer', format: { format: 'json', entity: type, identity: ['label'] } }) as const;
  const pack = testPack({
    id: CONTENT_PACK,
    features: { texts: { entities: { PackSnippet: row, PackPrompt: row } } },
    content: { 'pack-snippets': offered('./snippets', 'PackSnippet'), 'pack-prompts': offered('./prompts', 'PackPrompt') },
  });

  /** The pack's build, in the folder of the installed packs, which is where a restore looks */
  function contentPack(version: 'v1' | 'v2'): string {
    const dir = installedDir(CONTENT_PACK);
    const items = [
      { key: 'pack-snippets', entity: 'PackSnippet', label: 'Echo', contentHash: `echo-${version}` },
      { key: 'pack-prompts', entity: 'PackPrompt', label: 'Greet', contentHash: `greet-${version}` },
    ];
    const index = {
      version: 1,
      packId: CONTENT_PACK,
      entries: items.map(({ key, label }) => ({ key, count: 1, identity: ['label'], items: [{ key: label }] })),
    };
    writeBuild(dir, pack.manifest, {
      files: {
        [`${PACK_LAYOUT.contentDir}/${CONTENT_INDEX_FILE}`]: JSON.stringify(index),
        ...Object.fromEntries(
          items.map(({ key, ...record }) => [
            `${PACK_LAYOUT.contentDir}/${contentFile(key)}`,
            JSON.stringify({ records: [{ ...record, description: `theirs ${version}` }] }),
          ]),
        ),
      },
    });
    return dir;
  }

  const describedBy = (id: string) => untypedQuery.ids(id as EARS.EntityId).pickOne(['description'])?.description as string | undefined;

  let dir: string;
  beforeEach(() => {
    resetTestData();
    startTestRuntime({ entityTypes: ['PackSnippet', 'PackPrompt'] });
    dir = contentPack('v1');
    const { revision, integrity } = readPackBuild(dir);
    registry.registerPack({ ...pack, dir, build: { revision, files: integrity.files } });
    // The apply that writes both items and records what it wrote, which is what makes the rest an answer
    applyPacks([{ id: CONTENT_PACK, dir }]);
  });

  afterEach(() => {
    if (registry.getPackRegistration(CONTENT_PACK)) registry.unregisterPack(CONTENT_PACK);
  });

  const entityOf = (key: string, entity: 'PackSnippet' | 'PackPrompt') =>
    (untypedQuery(entity).where('contentKey', key).pickAll()[0] as { id: string } | undefined)?.id;
  const answer = (packs: Awaited<ReturnType<typeof runPacks>>, name: keyof PacksAsks, key: string) =>
    packs.ask(name, { packId: CONTENT_PACK, key });

  /**
   * **One item restored leaves every other entry alone**, which is the whole of what makes this request
   * safe to put behind a button. A selection naming one entry says nothing about the others, and a run
   * that read it as "everything else too" would write the pack's version over every item the user had
   * edited under every other entry — on a click that asked for one.
   */
  it('writes the item the user asked for, and nothing of any other entry', async () => {
    const prompt = entityOf(PROMPT_KEY, 'PackPrompt')!;
    untypedWrite(prompt as EARS.EntityId).set('description', 'mine');
    fs.rmSync(dir, { recursive: true, force: true });
    contentPack('v2');

    using packs = await runPacks();
    expect(await answer(packs, 'restoreContentItem', SNIPPET_KEY)).toEqual({ ok: true, value: undefined });

    expect(describedBy(entityOf(SNIPPET_KEY, 'PackSnippet')!), 'the item they asked for').toBe('theirs v2');
    expect(describedBy(prompt), 'and the one they did not, which they had edited').toBe('mine');
    expect(packs.told, 'the running systems read what it changed').toEqual(['PACK_CHANGED']);
  });

  it('is told of an item nothing can be restored for', async () => {
    using packs = await runPacks();
    expect(await answer(packs, 'restoreContentItem', 'not a content key')).toMatchObject(refused("doesn't name an item"));
    expect(packs.told).toEqual([]);
  });

  it('removes an item the user no longer wants, and what is recorded of it', async () => {
    using packs = await runPacks();
    expect(await answer(packs, 'deleteContentItem', PROMPT_KEY)).toEqual({ ok: true, value: undefined });
    expect(entityOf(PROMPT_KEY, 'PackPrompt')).toBeUndefined();
    expect(appliedContent.get(CONTENT_PACK).items[PROMPT_KEY], 'and nothing is left for a later apply to describe').toBeUndefined();
  });

  /**
   * **An offer the restore could not answer stays open.** A run that wrote nothing for the item has changed
   * nothing about it, and clearing the offer anyway would mean the user is never asked again about a
   * version they never received.
   */
  it('keeps the offer when the restore wrote nothing for that item', async () => {
    const offer = { kind: 'update' as const, parts: ['description'], contentHash: 'echo-v2' };
    appliedContent.record(CONTENT_PACK, { wrote: new Map(), offers: new Map([[SNIPPET_KEY, offer]]) });
    // The content no longer holds an item under that label, so the selection matches no record
    fs.writeFileSync(path.join(dir, PACK_LAYOUT.contentDir, contentFile('pack-snippets')), JSON.stringify({ records: [] }));
    reseal(dir);

    using packs = await runPacks();
    await answer(packs, 'restoreContentItem', SNIPPET_KEY);
    expect(appliedContent.get(CONTENT_PACK).items[SNIPPET_KEY]?.offer, 'still outstanding').toEqual(offer);
  });

  /** "Keep mine" records the version they declined, and the list then offers to reset it instead */
  it('records the version the user declined, and lists the item as one they keep', async () => {
    appliedContent.record(CONTENT_PACK, {
      wrote: new Map(),
      offers: new Map([[SNIPPET_KEY, { kind: 'update', parts: ['description'], contentHash: 'echo-v2' }]]),
    });

    using packs = await runPacks();
    expect(await answer(packs, 'dismissContentOffer', SNIPPET_KEY)).toEqual({ ok: true, value: undefined });

    const item = appliedContent.get(CONTENT_PACK).items[SNIPPET_KEY];
    expect(item?.dismissed, 'the version they were shown').toBe('echo-v2');
    expect(item?.offer, 'and the decision is taken').toBeUndefined();

    const pack = await packs.readAgain(CONTENT_PACK);
    expect(pack?.contentOffers, 'nothing outstanding').toEqual([]);
    expect(
      pack?.contentKept.map((k) => k.key),
      'and an item to reset to factory',
    ).toEqual([SNIPPET_KEY]);
  });
});
