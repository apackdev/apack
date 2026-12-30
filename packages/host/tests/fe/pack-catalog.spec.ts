// The packs as a window knows them: what the backend last told it, and the app's own before it has
import { beforeEach, describe, expect, it } from 'vitest';
import { testPack } from '@apackdev/host/testing';
import type { DslDefinitions } from '@apackdev/sdk/framework';
import { createWindowPackCatalog } from '../../src/fe/pack-catalog.ts';
import type { PackCatalogUpdate } from '../../src/features/packs/asks.ts';
import { hostManifest } from '../../src/features/manifest.ts';

const palette = [{ id: 'new', title: 'New card', shortcut: 'cmd+n', event: { type: 'CARD.NEW' } }] as const;
const mine = testPack({
  id: 'mine',
  features: {
    board: {
      search: () => [],
      surface: { label: 'Board', icon: 'Kanban', state: './state.ts', canvas: './canvas.vue', palette },
    },
    reminders: { attention: () => [], underWay: () => [] },
  },
}).manifest;
const running = (id: string) => ({ id, registrationId: `run-${id}`, manifest: mine });

let tell: (update: PackCatalogUpdate) => void;
/** The follows of the definitions that are going on, each ready to be told them */
let definitions: Set<(told: DslDefinitions) => void>;
let catalog: ReturnType<typeof createWindowPackCatalog>;
const connect = () => void catalog.connect().catch(() => {});

beforeEach(() => {
  definitions = new Set();
  catalog = createWindowPackCatalog(
    {
      catalog(next) {
        tell = next;
        return () => {};
      },
      dslDefinitions(next) {
        definitions.add(next);
        return () => definitions.delete(next);
      },
    },
    hostManifest,
  );
});

it("has the app's own pack, and its surfaces, before it is ever connected", () => {
  expect(catalog.status()).toBe('loading');
  expect(catalog.packs()).toEqual([{ manifest: hostManifest, enabled: true }]);
  expect(catalog.surfaces()).toContainEqual(
    expect.objectContaining({ featureRef: 'host/settings', enabled: true, declaration: hostManifest.features.settings!.surface }),
  );
  expect([catalog.running(), catalog.offers()]).toEqual([[], []]);
});

it('is what it was told last, in a copy of its own that nothing changes', () => {
  connect();
  const update = structuredClone({ packs: [{ manifest: mine, enabled: true, build: 'one' }], running: [] }) as PackCatalogUpdate;
  tell(update);
  expect(catalog.status()).toBe('ready');
  const [pack] = catalog.packs();
  Object.assign(update.packs[0], { enabled: false });
  expect(pack).toEqual({ manifest: mine, enabled: true, build: 'one' });
  expect(Reflect.set(pack.manifest, 'name', 'Changed')).toBe(false);
  expect(catalog.surfaces(), 'read once for each time it is told').toBe(catalog.surfaces());
  tell({ packs: [], running: [] });
  expect(catalog.packs()).toEqual([]);
  expect(catalog.surfaces()).toEqual([]);
});

it('keeps what it was told while it is disconnected, and says that it is', () => {
  connect();
  tell({ packs: [{ manifest: mine, enabled: true, build: 'one' }], running: [running('mine')] });
  catalog.disconnect();
  expect(catalog.status()).toBe('disconnected');
  expect(catalog.packs()).toHaveLength(1);
  expect(catalog.running().map(({ id }) => id)).toEqual(['mine']);
});

it('lists what the packs that run offer the whole window, by feature', () => {
  connect();
  const packs = [{ manifest: mine, enabled: true, build: 'one' }];
  tell({ packs, running: [] });
  expect(catalog.offers()).toEqual([]);
  tell({ packs, running: [running('mine')] });
  expect(catalog.offers()).toEqual([
    { ref: 'mine/board', label: 'Board', palette, isSearched: true, views: [] },
    { ref: 'mine/reminders', label: 'reminders', palette: [], isSearched: false, views: ['attention', 'underWay'] },
  ]);
});

describe('the types that a script editor completes from', () => {
  it('are asked for once something wants them, and again on each connection', () => {
    connect();
    let told = 0;
    catalog.subscribe(() => told++);
    tell({ packs: [], running: [] });
    expect([definitions.size, told]).toEqual([0, 1]);

    expect(catalog.dslDefinitions()).toEqual({});
    expect(definitions.size).toBe(1);
    const texts = { mine: { memo: 'declare const memo: string;' } };
    for (const next of definitions) next(texts);
    expect(catalog.dslDefinitions()).toEqual(texts);
    expect(told, 'so that what is open completes from them').toBe(2);

    catalog.disconnect();
    expect(definitions.size).toBe(0);
    expect(catalog.dslDefinitions()).toEqual(texts);
    connect();
    expect(definitions.size).toBe(1);
  });

  it('are asked for as soon as there is a connection when they were wanted before', () => {
    catalog.dslDefinitions();
    expect(definitions.size).toBe(0);
    connect();
    expect(definitions.size).toBe(1);
  });
});
