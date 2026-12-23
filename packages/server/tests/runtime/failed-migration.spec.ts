// A pack of which a migration fails over the rows there are: its code would run over rows it can't read, so it doesn't run,
// Settings says why, and the rest of the app goes on. In the app as it is composed: the real databases, bus and views
import { state } from '@apackdev/state';
import { appState } from '@apackdev/host/app-state';
import type { InstalledPackSummary } from '@apackdev/host/packs';
import { beforeEach, expect, it, vi } from 'vitest';
import { startApp, type App } from '../../src/runtime/index.ts';
import { useDataDir } from '../_support/data-dir.ts';
import { installPack } from '../_support/installed-pack.ts';

useDataDir('failed-migration');

/** What each pack's migration does, given the pack's id */
const migrate = vi.fn((_packId: string) => {});
beforeEach(() => void migrate.mockReset());
const failMemos = () =>
  migrate.mockImplementation((packId) => {
    if (packId === 'memos') throw new Error('a memo has no title');
  });

// Two packs, each with one system and one migration
Object.assign(globalThis, { migratedPacks: { machine: state<{}, { type: 'PING' }>()({}), migrate } });
for (const id of ['memos', 'notes']) {
  await installPack(
    {
      id,
      name: id,
      version: '1.0.0',
      features: { list: { description: 'A list', system: { entry: 'system.ts' } } },
      migrations: { pack: { '1.0.0': { description: 'Give each a title', up: 'migration.ts#up' } } },
    },
    `{
      features: { list: { system: { machine: globalThis.migratedPacks.machine, receives: [] } } },
      migrations: { pack: [{ target: '1.0.0', description: 'Give each a title', up: () => globalThis.migratedPacks.migrate('${id}') }] },
    }`,
  );
}

const running = (app: App) => ['memos/list', 'notes/list'].filter((ref) => app.bus.getSystem(ref) !== undefined);

/** The packs as Settings is given them while it shows them */
function openSettings(app: App) {
  let packs: InstalledPackSummary[] = [];
  const following = app.views.watch({ ref: 'host/packs', view: 'list', args: {} }, (update) => {
    if ('value' in update) ({ packs } = update.value as { packs: InstalledPackSummary[] });
  });
  return { problemOf: (id: string) => packs.find((pack) => pack.id === id)?.loadProblem, [Symbol.dispose]: () => following.stop() };
}

it('starts the app without it, and with it once its migration runs', async () => {
  failMemos();
  {
    await using app = await startApp();
    using settings = openSettings(app);

    expect(running(app)).toEqual(['notes/list']);
    await expect.poll(() => settings.problemOf('memos')).toBe('its migration to 1.0.0 failed: a memo has no title');
    expect(settings.problemOf('notes')).toBeUndefined();
    expect(appState.get().packVersions).toEqual({ notes: '1.0.0' });
  }

  migrate.mockReset();
  await using app = await startApp();

  expect(migrate.mock.calls).toEqual([['memos']]);
  expect(running(app)).toEqual(['memos/list', 'notes/list']);
});

it('stops it when it fails after a reset, and says why where the packs are shown', async () => {
  await using app = await startApp();
  using settings = openSettings(app);
  expect(running(app)).toEqual(['memos/list', 'notes/list']);
  expect(settings.problemOf('memos')).toBeUndefined();
  failMemos();

  await app.services.appData.reset();

  expect(running(app)).toEqual(['notes/list']);
  await expect.poll(() => settings.problemOf('memos')).toBe('its migration to 1.0.0 failed: a memo has no title');
  expect(appState.get().packVersions).toEqual({ notes: '1.0.0' });
});
