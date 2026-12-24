/**
 * A pack's start — its `onInit`, its pack-line migrations and its content apply — is one unit of data: when it fails,
 * none of what it wrote is kept. The failure is the apply throwing after it really applied, so every one of the three has
 * written by the time it does.
 *
 * And a pack of which its onInit or a migration fails doesn't start, wherever packs start, while the others do: its code,
 * and its content, are made for rows that went through both.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { _declarationRevision, PACK_SNAPSHOT_FORMAT } from '@apackdev/pack-format';
import { _appDirOf } from '@apackdev/sdk/env';
import { resetTestData } from '@apackdev/sdk/testing';
import { eventContractsFixture, sealBuild } from './build-fixture.ts';
import { registry } from './test-host.ts';

const failing = vi.hoisted(() => ({ apply: false }));
vi.mock('../../../src/packs/runtime/apply.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/packs/runtime/apply.ts')>();
  return {
    ...actual,
    applyPacks: (...args: Parameters<typeof actual.applyPacks>) => {
      const applied = actual.applyPacks(...args);
      if (failing.apply) throw new Error('apply failed after writing');
      return applied;
    },
  };
});

const { appState, appliedContent } = await import('../../../src/app-state/index.ts');
const { installPackFromLocal } = await import('../../../src/packs/installer.ts');
const { loadAppPacks } = await import('../../../src/packs/runtime/loader.ts');
const { acceptInstalledPack, activatePack, teardownPack } = await import('../../../src/packs/runtime/lifecycle.ts');
const { reloadPackById } = await import('../../../src/packs/runtime/reload.ts');
const { startPacks } = await import('../../../src/packs/runtime/start.ts');

const PACK_ID = 'atomic-pack';
const OTHER_ID = 'other-pack';
const INIT_MARK = 'written-by-onInit';

let tmpDir: string;
const env = { APACK_ENV: process.env.APACK_ENV, APACK_USER_DATA_DIR: process.env.APACK_USER_DATA_DIR };
const bus = { send: vi.fn() };
/** What each pack's onInit does once it has written, given the pack's id */
const init = vi.fn((_packId: string) => {});
/** What each pack's migration does, given its target */
const migrate = vi.fn((_target: string) => {});

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'start-atomicity-'));
  process.env.APACK_ENV = 'test';
  process.env.APACK_USER_DATA_DIR = tmpDir;
  resetTestData();
  failing.apply = false;
  init.mockReset();
  migrate.mockReset();
  bus.send.mockReset();
  bus.send.mockImplementation((event) => {
    if (typeof event.afterStop === 'function') event.afterStop();
  });
  // What the pack's onInit writes: a row of the app's, since the fixture declares no entities of its own
  Object.assign(globalThis, {
    atomicPackInit: (packId: string) => {
      if (packId === PACK_ID) appState.update({ lastActiveSurface: INIT_MARK });
      init(packId);
    },
    atomicPackMigrate: (target: string) => migrate(target),
  });
});

const unregister = () => {
  for (const id of [PACK_ID, OTHER_ID]) if (registry.getPackRegistration(id)) registry.unregisterPack(id);
};

afterEach(() => {
  unregister();
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const packsDir = () => path.join(_appDirOf(tmpDir), 'packs');

/**
 * A built pack that writes in each part of its start: its onInit, its migrations (to 1.0.0, and from that version on to
 * 1.1.0) and one content source
 */
function writeSource({ id = PACK_ID, version = '1.0.0' } = {}): string {
  const source = path.join(tmpDir, `source-${id}-${version}`);
  const targets = ['1.0.0', '1.1.0'].filter((target) => target <= version);
  const manifest = {
    id,
    name: 'Atomic Pack',
    version,
    lifecycle: { onInit: 'hooks.ts#onInit' },
    content: { sources: { memos: { applier: 'memos.ts' } } },
    migrations: { pack: Object.fromEntries(targets.map((target) => [target, { description: 'memos', up: 'migration.ts#up' }])) },
  };
  fs.mkdirSync(source, { recursive: true });
  fs.writeFileSync(path.join(source, 'apack.json'), JSON.stringify(manifest));
  const write = (rel: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(source, 'dist', rel)), { recursive: true });
    fs.writeFileSync(path.join(source, 'dist', rel), content);
  };
  const declarationRevision = _declarationRevision(manifest as never);
  const migrations = targets.map(
    (target) => `{ target: '${target}', description: 'memos', up: () => globalThis.atomicPackMigrate('${target}') }`,
  );
  write(
    'runtime/index.cjs',
    `module.exports = { registration: { id: '${id}', features: {}, declarationRevision: '${declarationRevision}', `
      + `lifecycle: { onInit() { globalThis.atomicPackInit('${id}'); } }, `
      + "appliers: [{ key: 'memos', apply: () => ({ created: 1, updated: 0, skipped: 0 }) }], "
      + `migrations: { pack: [${migrations.join(', ')}] } } };`,
  );
  // Another version's content is other content, so what is recorded of it says whether it was written
  write('runtime/content/memos.content.json', JSON.stringify([version]));
  write('runtime/content/content.json', JSON.stringify({ version: 1, packId: id, entries: [] }));
  write(
    'types/snapshot.json',
    JSON.stringify({
      declarationRevision,
      format: PACK_SNAPSHOT_FORMAT,
      manifest,
      eventContracts: eventContractsFixture(manifest as never),
      types: { entities: {}, relKinds: {}, roles: {} },
      entityDestinations: {},
      facades: {},
    }),
  );
  sealBuild(source);
  return source;
}

/** What a start writes, each in a place of its own: onInit's row, the migrations' version, the apply's revision */
const written = (id = PACK_ID) => ({
  init: appState.get().lastActiveSurface === INIT_MARK,
  migrated: appState.get().packVersions?.[id],
  // No revision reads as an empty one
  applied: appliedContent.get(id).revision || undefined,
});

/** Installs the pack as an ask does: accepted while its files are being placed, started once they are */
async function installAndStart(source = writeSource()): Promise<boolean> {
  let start!: () => boolean;
  await installPackFromLocal(source, packsDir(), {
    accept: (candidate) => {
      start = acceptInstalledPack(registry, candidate.id, bus);
    },
  });
  return start();
}

/** The packs' start as a boot runs it, over what is installed */
async function startApp(): Promise<void> {
  unregister();
  loadAppPacks(registry);
  await startPacks(registry, (packId, problem) => teardownPack(registry, packId, bus, problem));
}

describe("a pack's start is one unit", () => {
  it('writes all three when it succeeds, which is what the failing cases undo', async () => {
    expect(await installAndStart()).toBe(true);
    expect(written()).toEqual({ init: true, migrated: '1.0.0', applied: expect.any(String) });
  });

  it('an install whose start fails leaves none of its rows, and says why it is not running', async () => {
    failing.apply = true;
    expect(await installAndStart()).toBe(false);
    expect(written()).toEqual({ init: false, migrated: undefined, applied: undefined });
    expect(registry.getPackRegistration(PACK_ID)).toBeNull();
    expect(registry.loadProblem(PACK_ID)).toContain('apply failed after writing');
  });

  it('an enable whose start fails leaves none of its rows either', async () => {
    await installPackFromLocal(writeSource(), packsDir());
    failing.apply = true;
    expect(activatePack(registry, PACK_ID, bus)).toBe(false);
    expect(written()).toEqual({ init: false, migrated: undefined, applied: undefined });
  });
});

it('stops a pack of which onInit throws at a start of the app, with nothing it wrote kept, and tries again at the next, while the others go on', async () => {
  for (const id of [PACK_ID, OTHER_ID]) await installPackFromLocal(writeSource({ id }), packsDir());
  init.mockImplementation((packId) => {
    if (packId === PACK_ID) throw new Error('its memos are locked');
  });

  await startApp();

  expect(written()).toEqual({ init: false, migrated: undefined, applied: undefined });
  expect(migrate, "the other pack's alone").toHaveBeenCalledTimes(1);
  expect(registry.getPackRegistration(PACK_ID)).toBeNull();
  expect(registry.loadProblem(PACK_ID)).toBe('initialization failed: its memos are locked');
  expect(written(OTHER_ID)).toMatchObject({ migrated: '1.0.0', applied: expect.any(String) });
  expect(registry.getPackRegistration(OTHER_ID)).not.toBeNull();

  init.mockReset();
  await startApp();

  expect(written()).toEqual({ init: true, migrated: '1.0.0', applied: expect.any(String) });
  expect(registry.loadProblem(PACK_ID)).toBeUndefined();
});

describe('a prerelease of a pack', () => {
  beforeEach(async () => {
    await installAndStart();
    migrate.mockClear();
    expect(await installAndStart(writeSource({ version: '1.1.0-beta.1' }))).toBe(true);
  });

  it("runs its release's migration when it starts, and no more until its version changes", async () => {
    expect(migrate.mock.calls).toEqual([['1.1.0']]);
    expect(written().migrated).toBe('1.1.0-beta.1');

    await reloadPackById(registry, PACK_ID, bus);
    expect(migrate.mock.calls).toEqual([['1.1.0']]);

    await installAndStart(writeSource({ version: '1.1.0' }));
    expect(migrate.mock.calls).toEqual([['1.1.0'], ['1.1.0']]);
    expect(written().migrated).toBe('1.1.0');
  });

  it('goes on when a reload of it fails, since its rows are in the form its code reads', async () => {
    failing.apply = true;
    bus.send.mockClear();

    await expect(reloadPackById(registry, PACK_ID, bus)).rejects.toThrow("its data wasn't brought up to date: apply failed after writing");

    expect(registry.getPackRegistration(PACK_ID)).not.toBeNull();
    expect(bus.send.mock.calls.map(([event]) => event.type)).toEqual(['RELOAD_PACK', 'PACK_CHANGED']);
  });
});

describe('a pack of which a migration fails', () => {
  const failAt = (failed: string) =>
    migrate.mockImplementation((target) => {
      if (target === failed) throw new Error('its memos have no title');
    });
  const started = () =>
    bus.send.mock.calls.map(([event]) => event.type).filter((type) => type === 'RELOAD_PACK' || type === 'ACTIVATE_PACK');

  it.each([
    ['is installed', () => installAndStart()],
    ['is turned on', () => installPackFromLocal(writeSource(), packsDir()).then(() => activatePack(registry, PACK_ID, bus))],
  ])("doesn't start when it %s, leaves none of its rows, and says which one failed and why", async (_when, start) => {
    failAt('1.0.0');

    expect(await start()).toBe(false);

    expect(written()).toEqual({ init: false, migrated: undefined, applied: undefined });
    expect(registry.getPackRegistration(PACK_ID)).toBeNull();
    expect(registry.loadProblem(PACK_ID)).toContain('its migration to 1.0.0 failed: its memos have no title');
  });

  describe('of a version that replaces the one that runs', () => {
    let before: ReturnType<typeof written>;
    beforeEach(async () => {
      await installAndStart();
      appState.update({ lastActiveSurface: 'what the user opened since' });
      before = written();
      expect(before).toEqual({ init: false, migrated: '1.0.0', applied: expect.any(String) });
      bus.send.mockClear();
    });
    /** The new version is in place on disk, and the old one runs, as when `apack pack dev` has built it */
    const rebuild = () => installPackFromLocal(writeSource({ version: '1.1.0' }), packsDir());

    it('stops the pack when it is updated, over the data as they were', async () => {
      failAt('1.1.0');

      expect(await installAndStart(writeSource({ version: '1.1.0' }))).toBe(false);

      expect(written()).toEqual(before);
      expect(registry.getPackRegistration(PACK_ID)).toBeNull();
      expect(registry.loadProblem(PACK_ID)).toContain('its migration to 1.1.0 failed: its memos have no title');
      expect(started()).toEqual([]);
    });

    it.each([
      ['the migration fails', () => failAt('1.1.0'), 'its migration to 1.1.0 failed: its memos have no title'],
      ['what follows the migration fails, which undoes it', () => void (failing.apply = true), 'apply failed after writing'],
    ])('stops the pack when it is reloaded and %s, over the data as they were', async (_what, fail, why) => {
      await rebuild();
      fail();

      await expect(reloadPackById(registry, PACK_ID, bus)).rejects.toThrow(why);

      expect(written()).toEqual(before);
      expect(registry.getPackRegistration(PACK_ID)).toBeNull();
      expect(registry.loadProblem(PACK_ID)).toContain(why);
      expect(started()).toEqual([]);
    });

    it('runs it again once a reload brings its data up to date', async () => {
      await rebuild();
      failAt('1.1.0');
      await expect(reloadPackById(registry, PACK_ID, bus)).rejects.toThrow('1.1.0');
      migrate.mockReset();

      await reloadPackById(registry, PACK_ID, bus);

      expect(written()).toEqual({ init: true, migrated: '1.1.0', applied: expect.not.stringMatching(before.applied!) });
      expect(registry.getPackRegistration(PACK_ID)).not.toBeNull();
      expect(registry.loadProblem(PACK_ID)).toBeUndefined();
      expect(started()).toEqual(['RELOAD_PACK']);
    });

    it('stops the pack at a start of the app, with none of its content written, and tries again at the next, while the others go on', async () => {
      await installPackFromLocal(writeSource({ id: OTHER_ID }), packsDir());
      await rebuild();
      failAt('1.1.0');

      await startApp();

      expect(written()).toEqual({ ...before, init: true });
      expect(registry.getPackRegistration(PACK_ID)).toBeNull();
      expect(registry.loadProblem(PACK_ID)).toBe('its migration to 1.1.0 failed: its memos have no title');
      expect(written(OTHER_ID)).toMatchObject({ migrated: '1.0.0', applied: expect.any(String) });
      expect(registry.getPackRegistration(OTHER_ID)).not.toBeNull();

      migrate.mockReset();
      await startApp();

      expect(migrate.mock.calls).toEqual([['1.1.0']]);
      expect(written()).toEqual({ init: true, migrated: '1.1.0', applied: expect.not.stringMatching(before.applied!) });
      expect(registry.loadProblem(PACK_ID)).toBeUndefined();
    });
  });
});
