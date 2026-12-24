import { beforeEach, expect, it } from 'vitest';
import { boundEars, untypedQuery, untypedCreate } from '@apackdev/sdk/ears';
import type { EARS } from '@apackdev/sdk';
import { resetTestData } from '@apackdev/sdk/testing';
import { list, object, text } from '@apackdev/sdk/define';
import { _appSettingsDefinition } from '@apackdev/sdk/framework';
import { testPack } from '@apackdev/host/testing';
import { registry } from '../../packs/runtime/test-host.ts';
import { createSettingsStore } from '../../../src/features/settings/be/store.ts';

const id = 'Settings-app' as EARS.EntityId;
beforeEach(() => resetTestData());
const store = () => createSettingsStore({ ears: boundEars, catalog: () => registry.settingsCatalog() });

it('provides and resets app preferences without default-setup and owns returned values', () => {
  const settings = store();
  expect(settings.get({ kind: 'app' })).toEqual(_appSettingsDefinition.defaults);
  expect(untypedQuery.ids(id).pickOne(['data'])).toBeUndefined();
  const first = settings.get<{ shortcuts: Record<string, string> }>({ kind: 'app' });
  first.shortcuts['host/application/palette'] = 'cmd+j';
  expect(settings.get({ kind: 'app' })).toEqual(_appSettingsDefinition.defaults);
  settings.set({ kind: 'app' }, ['personal', 'name'], 'Ada');
  expect(settings.getOverrides()).toEqual({ app: { personal: { name: 'Ada' } } });
  settings.reset({ kind: 'app' });
  expect(settings.get({ kind: 'app' })).toEqual(_appSettingsDefinition.defaults);
});

it('keeps the keys of each command by its name: others, none, and those of one that isn’t there', () => {
  const settings = store();
  const app = { kind: 'app' } as const;
  settings.set(app, ['shortcuts', 'host/application/palette'], 'cmd+j');
  settings.set(app, ['shortcuts', 'core/code/save'], null);
  settings.set(app, ['shortcuts', 'gone/board/new'], 'cmd+n');
  settings.reset(app, ['shortcuts', 'host/application/palette']);
  const kept = { 'core/code/save': null, 'gone/board/new': 'cmd+n' };
  expect([settings.get(app), settings.getOverrides()]).toMatchObject([{ shortcuts: kept }, { app: { shortcuts: kept } }]);
  settings.reset(app, ['shortcuts']);
  expect(settings.get(app)).toEqual(_appSettingsDefinition.defaults);
});

it.each([
  [['projects'], [{ name: 'Missing directories and color' }]],
  [['shortcuts', 'host/application/palette'], 1],
  [['personal', 'name'], undefined],
  [['unknown'], true],
])('refuses invalid app writes at %j without storing them', (path, value) => {
  const settings = store();
  expect(() => settings.set({ kind: 'app' }, path as string[], value)).toThrow();
  expect(settings.getOverrides()).toEqual({});
});

it('refuses writes retaining invalid app values, including an unchanged replacement', () => {
  const data = { app: { projects: 'invalid' } };
  untypedCreate('Settings', { id }).set('data', data);
  const settings = store();
  const heard: string[] = [];
  settings.onChange((change) => heard.push(change));
  expect(() => settings.set({ kind: 'app' }, ['personal', 'name'], 'Ada')).toThrow();
  expect(() => settings.replaceAll(settings.getAll())).toThrow();
  expect(settings.getOverrides()).toEqual(data);
  expect(heard).toEqual([]);
  settings.reset({ kind: 'app' });
  settings.set({ kind: 'app' }, ['personal', 'name'], 'Ada');
  expect(settings.getOverrides()).toEqual({ app: { personal: { name: 'Ada' } } });
});

it('keeps a pack group named app separate from host preferences', () => {
  registry.registerPack(
    testPack({ id: 'app-claim', settings: { app: { title: 'App', fields: { name: text({ default: 'pack value' }) } } } }),
  );
  try {
    expect(store().get({ kind: 'app' })).toEqual(_appSettingsDefinition.defaults);
    expect(store().get({ kind: 'pack', packId: 'app-claim', groupId: 'app' })).toEqual({ name: 'pack value' });
  } finally {
    registry.unregisterPack('app-claim');
  }
});

it('refuses newly missing required fields in feature arrays too', () => {
  registry.registerPack(
    testPack({ id: 'array-settings', features: { entries: { settings: { items: list(object({ name: text() }), { default: [] }) } } } }),
  );
  try {
    const settings = createSettingsStore({ ears: boundEars, catalog: () => registry.settingsCatalog() });
    expect(() =>
      settings.set({ kind: 'feature', featureRef: 'array-settings/entries' as import('@apackdev/sdk/define').FeatureRef }, ['items'], [{}]),
    ).toThrow('name');
    expect(settings.getOverrides()).toEqual({});
  } finally {
    registry.unregisterPack('array-settings');
  }
});

it('refuses unknown root sections even when unchanged', () => {
  const data = { obsolete: { value: true } };
  untypedCreate('Settings', { id }).set('data', data);
  const settings = store();
  expect(() => settings.set({ kind: 'app' }, ['personal', 'name'], 'Ada')).toThrow("isn't allowed here");
  expect(settings.getOverrides()).toEqual(data);
  settings.resetAll();
  expect(settings.getOverrides()).toEqual({});
});

it('tells of a pack’s defaults as it comes, and keeps what the user chose once it is gone, until told to stop', () => {
  const pack = testPack({ id: 'observed', settings: { assistant: { title: 'Assistant', fields: { name: text({ default: 'Ada' }) } } } });
  const settings = createSettingsStore({ ears: boundEars, catalog: registry.settingsCatalog, onCatalogChanged: registry.onCatalogChanged });
  const heard: unknown[] = [];
  const stop = settings.onChange(() => heard.push(settings.getAll().packs.observed));
  registry.registerPack(pack);
  settings.set({ kind: 'pack', packId: 'observed', groupId: 'assistant' }, ['name'], 'Grace');
  registry.unregisterPack('observed');
  expect(heard).toEqual([{ assistant: { name: 'Ada' } }, { assistant: { name: 'Grace' } }, { assistant: { name: 'Grace' } }]);
  expect(settings.getOverrides()).toEqual({ packs: { observed: { assistant: { name: 'Grace' } } } });
  stop();
  registry.registerPack(pack);
  expect(heard).toHaveLength(3);
  registry.unregisterPack('observed');
});
