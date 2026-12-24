// The boot's migrations runners: a migration on the `app` line runs against the app version, one on the `pack` line against
// its pack's own, each once, and both versions are recorded. Which line is what the pack says, not where the pack came from.
// A beta runs its release's migrations (again when its version changes), a development build runs every pending one, and a
// failed migration stops the rest and records nothing.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { testPack } from '@apackdev/host/testing';

// The migrations runner reads the app environment; a test build runs release rules
process.env.APACK_ENV = 'test';
import { registry, TEST_APP_VERSION } from '../packs/runtime/test-host.ts';

/** The app version the runner reads; the test host's unless a test sets one */
const version = vi.hoisted(() => ({ current: undefined as string | undefined }));
vi.mock('@apackdev/sdk/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@apackdev/sdk/utils')>();
  return { ...actual, getAppVersion: () => version.current ?? actual.getAppVersion() };
});

import { startPacks } from '../../src/packs/runtime/start.ts';
import type { PackMigrationTarget } from '../../src/migrations/index.ts';
import { pendingPackMigrations, runAppMigrations, runPackMigrations } from '../../src/migrations/index.ts';
import { appState } from '../../src/app-state/index.ts';
import { resetTestData } from '@apackdev/sdk/testing';

describe('boot migrations', () => {
  it('run once each on their own line, after what a pack starts with', async () => {
    resetTestData();
    appState.update({ version: '0.0.0' });
    const ran: string[] = [];
    // The app is at TEST_APP_VERSION and the pack at 9.0.0, so what its `pack` line has at 2.0.0 is pending there and would
    // be far past the cap on the app's
    const pack = testPack({
      id: 'two-lines',
      version: '9.0.0',
      onInit: () => void ran.push('init'),
      migrations: {
        app: { [TEST_APP_VERSION]: { description: 'for the app', up: () => void ran.push('app') } },
        pack: { '2.0.0': { description: 'for the pack', up: () => void ran.push('pack') } },
      },
    });
    registry.registerPack(pack);
    const start = () => startPacks(registry, () => Promise.reject(new Error('Stopped')));
    try {
      await start();
      expect(ran).toEqual(['init', 'app', 'pack']);
      expect(appState.get()).toMatchObject({ version: TEST_APP_VERSION, packVersions: { 'two-lines': '9.0.0' } });
      await start();
      expect(ran).toEqual(['init', 'app', 'pack', 'init']);
    } finally {
      registry.unregisterPack('two-lines');
    }
    expect([registry.packMigrationTargets('app'), registry.packMigrationTargets('pack')], 'gone with the pack').toEqual([[], []]);
  });

  it.each([
    ['whose id every object has a member of', 'constructor', '2.0.0'],
    ['whose version says how it was built', 'built-pack', '2.0.0+build.1'],
  ])('run once of a pack %s', (_what, packId, version) => {
    resetTestData();
    const up = vi.fn();
    const target: PackMigrationTarget = { packId, version, migrations: [{ target: '1.0.0', description: 'once', up }] };
    for (let i = 0; i < 2; i++) expect(runPackMigrations([target])).toEqual([]);
    expect(up).toHaveBeenCalledOnce();
    expect(Object.entries(appState.get().packVersions)).toEqual([[packId, version]]);
  });

  it("stops a pack's migrations at a failure and answers which and why, records its version once they all ran, and keeps other packs'", () => {
    resetTestData();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // A disabled pack, not loaded this boot
    appState.update({ packVersions: { 'disabled-pack': '3.0.0' } });
    const ran: string[] = [];
    let failing: string | undefined = '1.1.0';
    const pack = {
      packId: 'failing-pack',
      version: '1.2.0',
      migrations: ['1.1.0', '1.2.0'].map((target) => ({
        target,
        description: target,
        up: () => {
          if (target === failing) throw new Error('failed');
          ran.push(target);
        },
      })),
    } satisfies PackMigrationTarget;
    const other: PackMigrationTarget = {
      packId: 'other-pack',
      version: '2.0.0',
      migrations: [{ target: '2.0.0', description: 'other', up: () => void ran.push('other') }],
    };

    expect(runPackMigrations([pack, other])).toEqual([{ packId: 'failing-pack', problem: 'its migration to 1.1.0 failed: failed' }]);
    expect(ran).toEqual(['other']);
    expect(appState.get().packVersions).toEqual({ 'disabled-pack': '3.0.0', 'other-pack': '2.0.0' });

    failing = undefined;
    expect(runPackMigrations([pack, other])).toEqual([]);
    expect(ran).toEqual(['other', '1.1.0', '1.2.0']);
    expect(appState.get().packVersions).toEqual({ 'disabled-pack': '3.0.0', 'other-pack': '2.0.0', 'failing-pack': '1.2.0' });
    vi.restoreAllMocks();
  });

  it("runs a prerelease pack's release migrations, not later ones, and again only when its version changes", () => {
    resetTestData();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    appState.update({ packVersions: { 'beta-pack': '1.0.0' } });
    const ran: string[] = [];
    const at = (version: string): PackMigrationTarget => ({
      packId: 'beta-pack',
      version,
      migrations: ['1.0.0', '1.1.0', '1.2.0'].map((target) => ({ target, description: target, up: () => void ran.push(target) })),
    });
    const waiting = (version: string) => pendingPackMigrations(at(version)).map(({ target }) => target);

    expect(waiting('1.1.0-beta.1')).toEqual(['1.1.0']);
    runPackMigrations([at('1.1.0-beta.1')]);
    expect(ran).toEqual(['1.1.0']);
    expect(appState.get().packVersions).toEqual({ 'beta-pack': '1.1.0-beta.1' });

    expect(waiting('1.1.0-beta.1')).toEqual([]);
    runPackMigrations([at('1.1.0-beta.1')]);
    expect(ran).toEqual(['1.1.0']);

    runPackMigrations([at('1.1.0-beta.2')]);
    expect(ran).toEqual(['1.1.0', '1.1.0']);

    runPackMigrations([at('1.1.0')]);
    expect(ran).toEqual(['1.1.0', '1.1.0', '1.1.0']);
    expect(appState.get().packVersions).toEqual({ 'beta-pack': '1.1.0' });
    vi.restoreAllMocks();
  });
});

describe('which migrations run', () => {
  /** The gate pack's migrations that ran, and the one that fails when set */
  const ran: string[] = [];
  let failing: string | undefined;

  /** On the app's line: the pack's own version is never compared with anything */
  const migration = (target: string) => ({
    description: target,
    up: () => {
      if (target === failing) throw new Error(`${target} failed`);
      ran.push(target);
    },
  });
  beforeAll(() => {
    registry.registerPack(
      testPack({
        id: 'migrations-gate',
        migrations: { app: { '0.3.14': migration('0.3.14'), '0.4.0': migration('0.4.0'), '0.4.1': migration('0.4.1') } },
      }),
    );
  });
  afterAll(() => registry.unregisterPack('migrations-gate'));

  beforeEach(() => {
    resetTestData();
    ran.length = 0;
    failing = undefined;
    version.current = undefined;
    appState.update({ version: '0.3.14' });
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env.APACK_ENV = 'test';
  });

  it.each(['beta', 'preview'])("runs a %s's release migrations, not later ones, and again only when its version changes", (channel) => {
    process.env.APACK_ENV = channel;
    version.current = `0.4.0-${channel}.0`;
    expect(runAppMigrations(registry)).toBe(true);
    expect(ran).toEqual(['0.4.0']);
    expect(appState.get().version).toBe(`0.4.0-${channel}.0`);

    runAppMigrations(registry);
    expect(ran).toEqual(['0.4.0']);

    version.current = `0.4.0-${channel}.1`;
    runAppMigrations(registry);
    expect(ran).toEqual(['0.4.0', '0.4.0']);

    version.current = '0.4.0';
    runAppMigrations(registry);
    expect(ran).toEqual(['0.4.0', '0.4.0', '0.4.0']);
    expect(appState.get().version).toBe('0.4.0');
  });

  it("runs nothing past a release's version", () => {
    version.current = '0.4.0';
    runAppMigrations(registry);
    expect(ran).toEqual(['0.4.0']);
  });

  it('runs every pending migration on a development build, on each boot', () => {
    process.env.APACK_ENV = 'development';
    version.current = '0.3.14';

    runAppMigrations(registry);
    expect(ran).toEqual(['0.4.0', '0.4.1']);
    expect(appState.get().version).toBe('0.3.14');

    runAppMigrations(registry);
    expect(ran).toEqual(['0.4.0', '0.4.1', '0.4.0', '0.4.1']);
  });

  it('stops at a failed migration and records no version, so the next boot runs from it', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    failing = '0.4.0';

    expect(runAppMigrations(registry)).toBe(false);
    expect(ran).toEqual([]);
    expect(appState.get().version).toBe('0.3.14');

    failing = undefined;
    expect(runAppMigrations(registry)).toBe(true);
    expect(ran).toEqual(['0.4.0', '0.4.1']);
    expect(appState.get().version).toBe(TEST_APP_VERSION);
  });
});
