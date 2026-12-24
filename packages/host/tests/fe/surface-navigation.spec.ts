import { beforeEach, expect, it } from 'vitest';
import { testPack } from '@apackdev/host/testing';
import type { CatalogPack } from '@apackdev/sdk/framework';
import type { SurfaceDefinition } from '@apackdev/sdk/fe';
import { createFePackRegistry, type FePackRegistry } from '../../src/fe/pack-store.ts';
import { surfaceNavigationItems } from '../../src/fe/surface-navigation.ts';
import { declaredSurfaces } from '../../src/fe/surface-selection.ts';
import { neighbourOf } from '../../src/features/application/fe/surfaces.ts';

const pack = (id: string, label: string, more: { defaultVisible?: false; isPinned?: true } = {}): CatalogPack => ({
  manifest: testPack({
    id,
    features: { view: { description: `What ${label} is for`, surface: { label, icon: 'File', page: './page.vue', ...more } } },
  }).manifest,
  enabled: true,
  build: 'one',
});
const settings = pack('app', 'Settings');

let packs: CatalogPack[];
let frontends: FePackRegistry;
const items = (visibility = {}) =>
  surfaceNavigationItems(
    { surfaces: () => declaredSurfaces(packs), status: () => 'ready', running: () => [], subscribe: () => () => {} },
    frontends.surfaceBindings(),
    visibility,
  );
const ids = () => items().map(({ id }) => id);
const load = (id: string, build?: string) =>
  frontends.registerPackFE({ id, features: { view: { surface: { icon: { name: id } } as unknown as SurfaceDefinition } } }, { build });

beforeEach(() => {
  packs = [
    { enabled: true, manifest: { ...settings.manifest, id: 'host' } },
    pack('second', 'Second'),
    pack('first', 'First', { defaultVisible: false }),
  ];
  frontends = createFePackRegistry();
});

it('lists the surfaces of the packs that are on as they come, the app’s own after them and pinned ones last', () => {
  expect(ids()).toEqual(['second/view', 'first/view', 'host/view']);
  expect(neighbourOf(items({ 'first/view': true }), 'second/view' as never, 'up')?.id).toBe('host/view');
  packs[1] = pack('second', 'Second', { isPinned: true });
  expect(ids()).toEqual(['first/view', 'host/view', 'second/view']);
  packs[1] = { ...packs[1], enabled: false };
  expect(ids()).toEqual(['first/view', 'host/view']);
});

it('names each and says what it is for before its code is there, which brings the icon while it is of the installed build', () => {
  expect(items()[0]).toMatchObject({ label: 'Second', description: 'What Second is for', icon: undefined, loaded: false });
  load('first', 'one');
  load('second', 'one');
  expect(ids(), 'what loads first doesn’t come first').toEqual(['second/view', 'first/view', 'host/view']);
  expect(items()[0]).toMatchObject({ icon: { name: 'second' }, loaded: true });
  load('second', 'before');
  expect(items()[0]).toMatchObject({ icon: undefined, loaded: false });
});

it('shows those that aren’t hidden to begin with, unless the person chose', () => {
  const shown = (visibility?: object) =>
    items(visibility)
      .filter(({ visible }) => visible)
      .map(({ id }) => id);
  expect(shown()).toEqual(['second/view', 'host/view']);
  expect(shown({ 'first/view': true, 'second/view': false })).toEqual(['first/view', 'host/view']);
});
