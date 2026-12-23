import { createNativeFrontendTestRegistry } from '@apackdev/host/fe/testing';
import { expect, it, vi } from 'vitest';

const feature = { kind: 'feature', featureRef: 'owner/shared' } as const;
const group = { kind: 'pack', packId: 'owner', groupId: 'shared' } as const;
const featureForm = { name: 'FeatureForm' };
const groupForm = { name: 'GroupForm' };

it('registers feature and group forms independently of surfaces and keeps identical local names distinct', () => {
  const packs = createNativeFrontendTestRegistry();
  packs.registerFixture({ id: 'owner', features: { shared: { settingsForm: featureForm } }, settingsForms: { shared: groupForm } });
  expect(packs.getRegisteredSurfaces()).toEqual([]);
  expect(packs.settingsForm(feature)).toBe(featureForm);
  expect(packs.settingsForm(group)).toBe(groupForm);
  packs.registerFixture({ id: 'other', settingsForms: { shared: { name: 'OtherForm' } } });
  packs.unregisterPackFE('owner');
  expect(packs.settingsForm(feature)).toBeUndefined();
  expect(packs.settingsForm(group)).toBeUndefined();
  expect(packs.settingsForm({ ...group, packId: 'other' })).toEqual({ name: 'OtherForm' });
});

it('finds the component of a part by the page it is on and the path that page names it by', () => {
  const packs = createNativeFrontendTestRegistry();
  const cache = { name: 'Cache' };
  const backup = { name: 'Backup' };
  packs.registerFixture({
    id: 'owner',
    features: { shared: { settingsParts: { 'src/Cache.vue': cache } } },
    settingsForms: { shared: groupForm },
    settingsParts: { shared: { 'src/Backup.vue': backup }, parted: { 'src/Cache.vue': cache } },
  });
  expect(packs.settingsPart(feature, 'src/Cache.vue')).toBe(cache);
  expect(packs.settingsPart(feature, 'src/Backup.vue')).toBeUndefined();
  expect(packs.settingsForm(feature)).toBeUndefined();
  expect(packs.settingsPart(group, 'src/Backup.vue')).toBe(backup);
  expect(packs.settingsForm(group)).toBe(groupForm);
  expect(packs.settingsPart({ ...group, groupId: 'parted' }, 'src/Cache.vue')).toBe(cache);
  packs.unregisterPackFE('owner');
  expect(packs.settingsPart(feature, 'src/Cache.vue')).toBeUndefined();
  expect(packs.settingsPart(group, 'src/Backup.vue')).toBeUndefined();
});

it('publishes accepted forms atomically and never publishes a refused registration', () => {
  const packs = createNativeFrontendTestRegistry();
  const read = vi.fn(() => packs.settingsForm(group));
  const stop = packs.onChanged(read);
  expect(() =>
    packs.registerFixture({
      id: 'owner',
      settingsForms: { shared: groupForm },
      bindSettings: () => {
        throw new Error('refused');
      },
    }),
  ).toThrow('requires host-bound');
  expect(read).not.toHaveBeenCalled();
  expect(packs.settingsForm(group)).toBeUndefined();
  packs.registerFixture({ id: 'owner', settingsForms: { shared: groupForm } });
  expect(read.mock.results[0].value).toBe(groupForm);
  packs.unregisterPackFE('owner');
  expect(read.mock.results[1].value).toBeUndefined();
  stop();
  packs.registerFixture({ id: 'owner', settingsForms: { shared: groupForm } });
  expect(read).toHaveBeenCalledTimes(2);
});

it('refuses group IDs that could claim another owner', () => {
  const packs = createNativeFrontendTestRegistry();
  expect(() => packs.registerFixture({ id: 'owner', settingsForms: { 'other/shared': groupForm } })).toThrow();
  expect(() => packs.registerFixture({ id: 'owner', settingsParts: { 'other/shared': { 'src/Part.vue': groupForm } } })).toThrow();
  expect(packs.settingsForm({ ...group, packId: 'other' })).toBeUndefined();
});

it('isolates subscriber failure from acceptance and other readers', () => {
  const packs = createNativeFrontendTestRegistry();
  packs.onChanged(() => {
    throw new Error('broken view');
  });
  const read = vi.fn();
  packs.onChanged(read);
  expect(() => packs.registerFixture({ id: 'owner', settingsForms: { shared: groupForm } })).not.toThrow();
  expect(read).toHaveBeenCalledOnce();
  expect(packs.settingsForm(group)).toBe(groupForm);
});

it('retires frontend instance identity even when a replacement reuses the same components', () => {
  const packs = createNativeFrontendTestRegistry();
  packs.registerFixture({ id: 'owner', settingsForms: { shared: groupForm } });
  const original = packs.frontendIdentity('owner');
  expect(original).toBeDefined();
  expect(() => packs.preparePackFE({ kind: 'native', declaration: { id: 'owner' } }, { id: 'other' }, undefined, true)).toThrow();
  expect(packs.frontendIdentity('owner')).toBe(original);
  packs.unregisterPackFE('owner');
  expect(packs.frontendIdentity('owner')).toBeUndefined();
  packs.registerFixture({ id: 'owner', settingsForms: { shared: groupForm } });
  expect(packs.settingsForm(group)).toBe(groupForm);
  expect(packs.frontendIdentity('owner')).not.toBe(original);
});
