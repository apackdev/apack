// Which surfaces the packs say there are, which of them this window can draw, and which one opens an entity
import { state } from '@apackdev/state';
import { testPack } from '@apackdev/host/testing';
import type { CatalogPack } from '@apackdev/sdk/framework';
import type { FeatureRef } from '@apackdev/sdk/define';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  declaredSurfaces,
  findDefaultSurface,
  findEntityDestination,
  findSurface,
  getEligibleSurface,
  type ShellSurfaceCatalog,
} from '../../src/fe/surface-selection.ts';
import { createFePackRegistry } from '../../src/fe/pack-store.ts';

const page = (label: string, more: { default?: true; opens?: string[] } = {}) =>
  ({ label, icon: 'File', page: './page.vue', ...more }) as const;
const pack = (id: string, surface: ReturnType<typeof page>, build = 'one'): CatalogPack => ({
  manifest: testPack({ id, features: { notes: { description: 'Where notes are kept', surface }, clock: {} } }).manifest,
  enabled: true,
  build,
});

let status: ReturnType<ShellSurfaceCatalog['status']>;
let packs: CatalogPack[];
const catalog: ShellSurfaceCatalog = {
  status: () => status,
  surfaces: () => declaredSurfaces(packs),
  running: () => [],
  subscribe: () => () => {},
};
beforeEach(() => {
  status = 'ready';
  packs = [pack('mine', page('Notes'))];
});

it('are those that features declare, in the words of their packs', () => {
  expect(catalog.surfaces()).toEqual([
    {
      featureRef: 'mine/notes',
      packId: 'mine',
      enabled: true,
      build: 'one',
      declaration: packs[0].manifest.features.notes!.surface,
      description: 'Where notes are kept',
    },
  ]);
  expect(findSurface(catalog, 'mine/notes')?.declaration.label).toBe('Notes');
  expect(findSurface(catalog, 'mine/clock')).toBeUndefined();
});

it('open with the first by its address of those that ask to, whichever was installed first, and not with one that is off', () => {
  packs = [pack('second', page('Second', { default: true })), pack('first', page('First', { default: true })), ...packs];
  expect(findDefaultSurface(catalog)?.featureRef).toBe('first/notes');
  packs[1] = { ...packs[1], enabled: false };
  expect(findDefaultSurface(catalog)?.featureRef).toBe('second/notes');
  packs.splice(0, 2);
  expect(findDefaultSurface(catalog)).toBeUndefined();
});

describe('a surface that this window has the code of', () => {
  const frontends = createFePackRegistry();
  const register = (id: string, build?: string) =>
    frontends.registerPackFE({ id, features: { notes: { surface: { label: 'Notes', state: state()({}) } } } }, { build });
  const drawable = (ref = 'mine/notes') => getEligibleSurface(catalog, frontends.surfaceBindings(), ref as FeatureRef)?.id;

  it('can be drawn while the pack is on and the code is of the build that is installed', () => {
    expect(drawable()).toBeUndefined();
    register('mine', 'one');
    expect(drawable()).toBe('mine/notes');
    packs = [pack('mine', page('Notes'), 'two')];
    expect(drawable()).toBeUndefined();
    register('mine', 'two');
    expect(drawable()).toBe('mine/notes');
    packs = [{ ...packs[0], enabled: false }];
    expect(drawable()).toBeUndefined();
    packs = [];
    expect(drawable()).toBeUndefined();
  });

  it('can’t while nobody says which build is installed, but for the app’s own', () => {
    register('mine', 'one');
    register('host');
    packs.push({ manifest: { ...packs[0].manifest, id: 'host' }, enabled: true });
    status = 'disconnected';
    expect([drawable(), drawable('host/notes')]).toEqual([undefined, 'host/notes']);
    status = 'loading';
    expect([drawable(), drawable('host/notes')]).toEqual([undefined, 'host/notes']);
  });
});

it('open the entities they say they do, and it is told why none does', () => {
  const opens = (entity: string) => findEntityDestination(catalog, entity);
  packs.push(pack('cards', page('Cards', { opens: ['Card'] })));
  expect(opens('Card')).toMatchObject({ status: 'declared', destination: { featureRef: 'cards/notes' } });
  expect(opens('Memo')).toEqual({ status: 'unclaimed' });
  packs[1] = { ...packs[1], enabled: false };
  expect(opens('Card')).toMatchObject({ status: 'disabled', destinations: [{ featureRef: 'cards/notes' }] });
  packs.push(pack('replacement', page('Cards', { opens: ['Card'] })));
  expect(opens('Card')).toMatchObject({ status: 'declared', destination: { featureRef: 'replacement/notes' } });
  status = 'loading';
  expect(opens('Card')).toEqual({ status: 'loading' });
  status = 'disconnected';
  expect(opens('Card')).toEqual({ status: 'unavailable' });
});
