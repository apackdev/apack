// The pack frontends a window has registered. What one brings is found under its name until the pack goes, or until another
// frontend of the pack takes its place
import { state } from '@apackdev/state';
import type { PackFERegistration, SurfaceDefinition } from '@apackdev/sdk/fe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { createFePackRegistry, type FePackRegistry } from '../../src/fe/pack-store.ts';

const drawn = (name: string) => ({ name });
const surface = (label: string) =>
  ({ label, icon: drawn('Icon'), state: state()({}), canvas: drawn('Canvas') }) satisfies SurfaceDefinition;
const identity = { build: 'one', registrationId: 'run-one' };

/** A frontend with one of each part a pack can bring */
const notebook: PackFERegistration = {
  id: 'notebook',
  features: {
    notes: {
      surface: surface('Notes'),
      designation: 'notes',
      settingsForm: drawn('NotesSettings'),
      settingsParts: { './Preview.vue': drawn('NotesPreview') },
      references: {
        types: { note: { category: 'notes', icon: drawn('Note'), svgElements: [] } },
        categories: { notes: { label: 'Notes', icon: drawn('Notes'), useItems: vi.fn() } },
      },
    },
    reminders: { designation: 'clock', settingsIcon: drawn('Bell') },
  },
  settingsForms: { notes: drawn('GroupSettings') },
  settingsParts: { sync: { './Preview.vue': drawn('SyncPreview') } },
  steps: { stamp: drawn('Stamp') },
  artifacts: [{ type: 'page', fe: { icon: drawn('Page'), component: drawn('PageView') } }],
  blocks: [{ type: 'ask', kind: 'input', fe: { component: drawn('Ask') } }],
  textEditor: { mentions: { extensions: {} }, slashes: { extensions: {} } },
  appExtensions: { welcome: drawn('Welcome') },
};

/** Everything that is found of the notebook's */
const found = (packs: FePackRegistry) => ({
  surface: packs.surfaceBindings().get('notebook/notes'),
  roles: [packs.designation('notes'), packs.designation('clock')],
  pages: [
    packs.settingsForm({ kind: 'feature', featureRef: 'notebook/notes' as never }),
    packs.settingsForm({ kind: 'pack', packId: 'notebook', groupId: 'notes' }),
  ],
  parts: [
    packs.settingsPart({ kind: 'feature', featureRef: 'notebook/notes' as never }, './Preview.vue'),
    packs.settingsPart({ kind: 'pack', packId: 'notebook', groupId: 'sync' }, './Preview.vue'),
    packs.settingsPart({ kind: 'pack', packId: 'notebook', groupId: 'notes' }, './Preview.vue'),
  ],
  pageIcon: packs.settingsIcon({ kind: 'feature', featureRef: 'notebook/reminders' as never }),
  step: packs.stepIcon('notebook/stamp'),
  artifact: packs.artifactBindings().get('page'),
  block: packs.blockBindings().get('ask'),
  reference: packs.referenceTypes().get('note'),
  category: packs.referenceCategories().get('notes'),
  textEditor: packs.textEditor(),
  welcome: packs.appExtension('welcome'),
});
const nothing = {
  surface: undefined,
  roles: [undefined, undefined],
  pages: [undefined, undefined],
  parts: [undefined, undefined, undefined],
  pageIcon: undefined,
  step: undefined,
  artifact: undefined,
  block: undefined,
  reference: undefined,
  category: undefined,
  textEditor: [],
  welcome: undefined,
};

let packs: FePackRegistry;
beforeEach(() => {
  packs = createFePackRegistry();
});

describe("a pack's frontend", () => {
  it('is found under every name it has, with the pack and the build it is of, and is gone once it is taken out', () => {
    expect(found(packs)).toEqual(nothing);
    const { notes } = notebook.features!;
    const notesSurface = { ...notes.surface, id: 'notebook/notes' };
    expect(packs.registerPackFE(notebook, identity)).toEqual([notesSurface]);

    const own = { packId: 'notebook', build: 'one' };
    expect(found(packs)).toEqual({
      surface: { ...own, registrationId: 'run-one', binding: notesSurface },
      roles: ['notebook/notes', 'notebook/reminders'],
      pages: [notes.settingsForm, notebook.settingsForms!.notes],
      parts: [notes.settingsParts!['./Preview.vue'], notebook.settingsParts!.sync['./Preview.vue'], undefined],
      pageIcon: notebook.features!.reminders.settingsIcon,
      step: notebook.steps!.stamp,
      artifact: { ...own, binding: notebook.artifacts![0] },
      block: { ...own, binding: notebook.blocks![0] },
      reference: { ...own, binding: notes.references!.types.note },
      category: { ...own, binding: notes.references!.categories.notes },
      textEditor: [
        { ...own, groupId: 'mentions', binding: notebook.textEditor!.mentions },
        { ...own, groupId: 'slashes', binding: notebook.textEditor!.slashes },
      ],
      welcome: notebook.appExtensions!.welcome,
    });
    expect(packs.surfaces(), 'a feature that only plays a role has none').toEqual([notesSurface]);

    expect(packs.unregisterPackFE('notebook')).toEqual([notesSurface]);
    expect(found(packs)).toEqual(nothing);
    expect(packs.unregisterPackFE('notebook')).toEqual([]);
  });

  it('takes the place of the one before as a whole, and every reader is told once', () => {
    packs.registerPackFE(notebook, identity);
    const told = vi.fn((_packId: string) => [packs.surfaces().map(({ label }) => label), packs.artifactBindings().size]);
    packs.onChanged(told);
    packs.registerPackFE({ id: 'notebook', features: { notes: { surface: surface('New notes') } } });
    expect(told.mock.calls).toEqual([['notebook']]);
    expect(told.mock.results[0].value).toEqual([['New notes'], 0]);
    expect(packs.designation('notes')).toBeUndefined();
  });

  it('is told from the next of the same pack, even of one with the same components', () => {
    packs.registerPackFE(notebook, identity);
    const first = packs.frontendIdentity('notebook');
    expect(first).toEqual(identity);
    packs.registerPackFE({ id: 'other' });
    expect(packs.frontendIdentity('notebook')).toBe(first);
    packs.registerPackFE(notebook, identity);
    expect(packs.frontendIdentity('notebook')).toEqual(identity);
    expect(packs.frontendIdentity('notebook')).not.toBe(first);
    packs.unregisterPackFE('notebook');
    expect(packs.frontendIdentity('notebook')).toBeUndefined();
  });

  it('is what Vue leaves as it is, components and all', () => {
    packs.registerPackFE(notebook);
    for (const part of [packs.surfaceBindings().get('notebook/notes')!, packs.artifactBindings().get('page')!, packs.textEditor()[0]])
      expect(reactive(part)).toBe(part);
    const { binding } = packs.surfaceBindings().get('notebook/notes')!;
    expect(reactive(binding)).toBe(binding);
  });
});

it('has a name that two packs bring from the one registered last, and from the other again once that goes', () => {
  const other: PackFERegistration = {
    id: 'other',
    features: { notes: { surface: surface('Their notes'), designation: 'notes' } },
    artifacts: [{ type: 'page', fe: { icon: drawn('TheirPage'), component: drawn('TheirPageView') } }],
    appExtensions: { welcome: drawn('TheirWelcome') },
  };
  const owners = () => [packs.designation('notes'), packs.artifactBindings().get('page')!.packId, packs.appExtension('welcome')];
  const mine = ['notebook/notes', 'notebook', notebook.appExtensions!.welcome];
  packs.registerPackFE(notebook);
  packs.registerPackFE(other);
  expect(owners()).toEqual(['other/notes', 'other', other.appExtensions!.welcome]);
  expect(
    packs.surfaces().map(({ id }) => id),
    'surfaces have their pack in their names',
  ).toEqual(['notebook/notes', 'other/notes']);
  packs.unregisterPackFE('other');
  expect(owners()).toEqual(mine);
});

it('tells its other listeners when one fails, and none that has stopped', () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const heard = vi.fn();
  packs.onChanged(() => {
    throw new Error('broken view');
  });
  const stop = packs.onChanged(heard);
  packs.registerPackFE(notebook);
  expect(heard).toHaveBeenCalledOnce();
  expect(logged.mock.calls.flat().join(' ')).toContain('A listener of the pack frontends failed');
  stop();
  packs.unregisterPackFE('notebook');
  expect(heard).toHaveBeenCalledOnce();
});
