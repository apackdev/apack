// A pack that can't start over the rows there are: its `onInit` throws, or a migration of it fails. Its code would run
// over rows it can't read, so it doesn't run, whether the user installed it or the app ships it. Settings says why and can
// turn it off, the rest of the app goes on, and the next start tries again. In the app as it is composed: the real
// databases, bus and views
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { InstalledPackSummary } from '@apackdev/host/packs';
import type { PackManifest } from '@apackdev/pack-format';
import type { UntypedAskOutcome } from '@apackdev/sdk/events';
import { state } from '@apackdev/state';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startApp, type App } from '../../src/runtime/index.ts';
import { useDataDir } from '../_support/data-dir.ts';
import { installPack, writePack } from '../_support/installed-pack.ts';

const root = useDataDir('stopped-pack');
const dataDir = path.join(root, 'data');
const shippedDir = path.join(root, 'shipped');
vi.stubEnv('APACK_USER_DATA_DIR', dataDir);
vi.stubEnv('SHIPPED_PACKS_DIR', shippedDir);

type Step = 'onInit' | 'migration';
/** What each pack does at each step of its start */
const step = vi.fn((_step: Step, _packId: string) => {});
const failAt = (failing: Step, id: string) =>
  step.mockImplementation((at, packId) => {
    if (at === failing && packId === id) throw new Error('a memo has no title');
  });
const stepsOf = (id: string) => step.mock.calls.filter(([, packId]) => packId === id).map(([at]) => at);

Object.assign(globalThis, { startedPacks: { machine: state<{}, { type: 'PING' }>()({}), step } });

/** A pack with one system, and something to do at each step of its start */
const pack = (id: string): [PackManifest, string] => [
  {
    id,
    name: id,
    version: '1.0.0',
    features: { list: { description: 'A list', system: { entry: 'system.ts' } } },
    lifecycle: { onInit: 'hooks.ts#onInit' },
    migrations: { pack: { '1.0.0': { description: 'Give each a title', up: 'migration.ts#up' } } },
  },
  `{
    features: { list: { system: { machine: globalThis.startedPacks.machine, receives: [] } } },
    lifecycle: { onInit: () => globalThis.startedPacks.step('onInit', '${id}') },
    migrations: { pack: [{ target: '1.0.0', description: 'Give each a title', up: () => globalThis.startedPacks.step('migration', '${id}') }] },
  }`,
];
writePack(path.join(shippedDir, 'shipped'), ...pack('shipped'));

beforeEach(async () => {
  step.mockReset();
  fs.rmSync(dataDir, { recursive: true, force: true });
  for (const id of ['memos', 'notes']) await installPack(...pack(id));
});

const PACKS = ['memos', 'notes', 'shipped'];
const running = (app: App) => PACKS.filter((id) => app.bus.getSystem(`${id}/list`) !== undefined);
const without = (stopped: string) => PACKS.filter((id) => id !== stopped);

/** The packs as Settings is given them while it shows them, and its switch */
function openSettings(app: App) {
  let packs: InstalledPackSummary[] = [];
  const following = app.views.watch({ ref: 'host/packs', view: 'list', args: {} }, (update) => {
    if ('value' in update) ({ packs } = update.value as { packs: InstalledPackSummary[] });
  });
  return {
    pack: (id: string) => packs.find((shown) => shown.id === id),
    turn: (packId: string) =>
      new Promise<UntypedAskOutcome>((onDone) => {
        app.bus.ask({ to: 'host/packs', name: 'toggleEnabled', args: { packId }, client: 'window', onProgress: () => {}, onDone });
      }),
    [Symbol.dispose]: () => following.stop(),
  };
}

describe.each<[string, string, Step, string]>([
  ['an installed pack', 'memos', 'onInit', 'initialization failed: a memo has no title'],
  ['the pack the app ships', 'shipped', 'onInit', 'initialization failed: a memo has no title'],
  ['an installed pack', 'memos', 'migration', 'its migration to 1.0.0 failed: a memo has no title'],
  ['the pack the app ships', 'shipped', 'migration', 'its migration to 1.0.0 failed: a memo has no title'],
])('%s (%s) of which its %s fails', (_which, id, failing, problem) => {
  it('is left out at a start, which says why, and runs once it no longer fails', async () => {
    failAt(failing, id);
    {
      await using app = await startApp();
      using settings = openSettings(app);

      expect(running(app)).toEqual(without(id));
      await expect.poll(() => settings.pack(id)?.loadProblem).toBe(problem);
      expect(without(id).map((other) => settings.pack(other)?.loadProblem)).toEqual([undefined, undefined]);
    }

    step.mockReset();
    await using app = await startApp();

    expect(stepsOf(id)).toEqual(['onInit', 'migration']);
    expect(running(app)).toEqual(PACKS);
  });

  it('is stopped after a reset, which says why where the packs are shown', async () => {
    await using app = await startApp();
    using settings = openSettings(app);
    expect(running(app)).toEqual(PACKS);
    failAt(failing, id);

    await app.services.appData.reset();

    expect(running(app)).toEqual(without(id));
    await expect.poll(() => settings.pack(id)?.loadProblem).toBe(problem);
  });

  it('can be turned off in the app that left it out, and on again', async () => {
    failAt(failing, id);
    {
      await using app = await startApp();
      using settings = openSettings(app);
      expect(await settings.turn(id)).toMatchObject({ ok: true });
      await expect.poll(() => settings.pack(id)).toMatchObject({ enabled: false });
      expect(settings.pack(id)?.loadProblem).toBeUndefined();
    }
    step.mockClear();
    await using app = await startApp();
    using settings = openSettings(app);
    expect(stepsOf(id)).toEqual([]);
    expect(running(app)).toEqual(without(id));

    step.mockReset();
    expect(await settings.turn(id)).toMatchObject({ ok: true });

    await expect.poll(() => running(app)).toEqual(PACKS);
  });
});
