// A feature's system is told its settings when they change, whatever changed them
import { afterEach, beforeEach, expect, it } from 'vitest';
import { testPack } from '@apackdev/host/testing';
import { list, object, text } from '@apackdev/sdk/define';
import { boundEars } from '@apackdev/sdk/ears';
import { resetTestData, startTestRuntime, testRootEvents } from '@apackdev/sdk/testing';
import { HOST_ENTITY_TYPES } from '../../../../src/app-state/index.ts';
import { createSettingsStore } from '../../../../src/features/settings/be/store.ts';
import { tellFeaturesTheirSettings } from '../../../../src/features/settings/be/tell-features.ts';
import { settingsCatalogOf } from '../../../../src/packs/catalog.ts';
import type { LoadedPack } from '../../../../src/packs/registry.ts';

let catalog = settingsCatalogOf([]);
let changed = () => {};
/** Has the app know these packs and no other */
function install(...packs: LoadedPack[]): void {
  catalog = settingsCatalogOf(packs, catalog.revision + 1);
  changed();
}
const store = createSettingsStore({
  ears: boundEars,
  catalog: () => catalog,
  onCatalogChanged(listener) {
    changed = listener;
    return () => {};
  },
});
startTestRuntime({ settings: store, entityTypes: HOST_ENTITY_TYPES });

const read = { name: 'Read', color: 'blue' };
const write = { name: 'Write', color: 'red' };
const panel = { kind: 'feature', featureRef: 'demo/panel' } as const;

/** A pack whose features each have a list of modes, `modes` unless the user chose others */
const pack = (id: string, features: string[], modes = [read]) =>
  testPack({
    id,
    features: Object.fromEntries(
      features.map((feature) => [feature, { settings: { modes: list(object({ name: text(), color: text() }), { default: modes }) } }]),
    ),
  });

let told: Array<{ to: string; settings: unknown; changes: unknown }>;
let stops: Array<() => void>;

beforeEach(() => {
  resetTestData();
  install(pack('demo', ['panel', 'summary']));
  told = [];
  stops = [
    tellFeaturesTheirSettings(),
    testRootEvents.onSystemSend(({ to, event }) => {
      expect(event.type).toBe('FEATURE_SETTINGS_UPDATED');
      told.push({ to, settings: event.settings, changes: event.changes });
    }),
  ];
});
afterEach(() => stops.forEach((stop) => stop()));

it('tells the feature whose settings changed, with what changed in them, and no other', () => {
  store.set(panel, ['modes'], [{ ...read, name: 'Study' }, write]);
  expect(told).toEqual([
    {
      to: 'demo/panel',
      settings: { modes: [{ ...read, name: 'Study' }, write] },
      changes: { modes: { renames: [{ from: 'Read', to: 'Study' }], added: [write], removed: [] } },
    },
  ]);

  told.length = 0;
  store.set({ kind: 'app' }, ['projects'], []);
  expect(told).toEqual([]);
  store.resetAll();
  expect(told).toMatchObject([{ to: 'demo/panel', settings: { modes: [read] } }]);
});

it('tells the features of a pack that arrives, and those whose defaults its pack changed', () => {
  install(pack('demo', ['panel', 'summary']), pack('late', ['panel']));
  expect(told).toEqual([{ to: 'late/panel', settings: { modes: [read] }, changes: null }]);

  told.length = 0;
  install(pack('demo', ['panel', 'summary']), pack('late', ['panel'], [read, write]));
  expect(told).toMatchObject([{ to: 'late/panel', settings: { modes: [read, write] }, changes: { modes: { added: [write] } } }]);
});

it('tells the features of a pack that leaves nothing, nor the ones that stay', () => {
  install(pack('demo', ['panel', 'summary']), pack('late', ['panel']));
  told.length = 0;
  install(pack('demo', ['panel', 'summary']));
  expect(told).toEqual([]);
});

it('tells every feature once the data was replaced, without what changed, and nothing meanwhile', async () => {
  await store.whileReplacingData(async () => {
    store.set(panel, ['modes'], [write]);
    expect(told).toEqual([]);
  });
  expect(told).toEqual([
    { to: 'demo/panel', settings: { modes: [write] }, changes: null },
    { to: 'demo/summary', settings: { modes: [read] }, changes: null },
  ]);

  told.length = 0;
  store.reset(panel);
  expect(told).toHaveLength(1);
});

it('tells them although replacing the data failed, which may have changed it', async () => {
  const failing = store.whileReplacingData(async () => {
    throw new Error('disk full');
  });
  await expect(failing).rejects.toThrow('disk full');
  expect(told.map(({ to, changes }) => [to, changes])).toEqual([
    ['demo/panel', null],
    ['demo/summary', null],
  ]);
});

it('stops when it is told to', () => {
  stops.shift()!();
  store.set(panel, ['modes'], [write]);
  expect(told).toEqual([]);
});
