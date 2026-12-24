import { createNativeFrontendTestRegistry } from '@apackdev/host/fe/testing';
import { describe, expect, it, vi } from 'vitest';
import type { PackFERegistration } from '@apackdev/sdk/fe';
import { state } from '@apackdev/state';
const emptyState = () => state()({});
import { Extension } from '@tiptap/core';
import { ManifestSchema, type PackManifest } from '@apackdev/pack-format';

import { frontendBindingProblem } from '../../src/fe/declaration-binding.ts';

function fixture() {
  const component = { render: vi.fn() };
  const getHeight = vi.fn(() => 60);
  const editorExtension = Extension.create({ name: 'example' });
  const configure = vi.spyOn(editorExtension, 'configure');
  const isSuggestionActive = vi.fn(() => false);
  const manifest: PackManifest = {
    id: 'notes-pack',
    name: 'Notes',
    version: '1.0.0',
    features: {
      notes: {
        description: 'Feature declaration fixture.',
        surface: { label: 'Notes', state: 'src/surface.ts', default: true },
        designation: 'notes',
      },
      backend: { description: 'Feature declaration fixture.', system: { entry: 'src/system.ts' } },
      form: { description: 'Feature declaration fixture.', settings: { schema: { type: 'object' }, defaults: {}, form: 'src/form.vue' } },
      parts: {
        description: 'Feature declaration fixture.',
        settings: { schema: { type: 'object' }, defaults: {}, layout: [{ title: 'Cache', component: 'src/Cache.vue' }] },
      },
    },
    extensions: {
      settings: {
        preferences: { schema: { type: 'object' }, defaults: {}, form: 'src/preferences.vue' },
        parted: { schema: { type: 'object' }, defaults: {}, layout: [{ component: 'src/Cache.vue' }, { component: 'src/Backup.vue' }] },
        drawn: { schema: { type: 'object', properties: { name: { type: 'string' } } }, defaults: {}, layout: [{ fields: ['name'] }] },
      },
      artifacts: { text: { icon: 'File', fe: 'src/text.vue' } },
      blocks: { note: { kind: 'input', fe: 'src/block.vue' } },
      appExtensions: { toolbar: 'src/toolbar.vue' },
      textEditor: {
        tools: {
          extensions: { example: 'src/editor.ts#Example' },
          popups: { suggestions: 'src/editor.vue' },
          isSuggestionActive: 'src/editor.ts#isSuggestionActive',
        },
      },
      dsl: { notes: { prefix: 'n', entry: 'src/schema.ts', targets: ['monaco'], globals: { foo: 'Foo' } } },
    },
  };
  expect(ManifestSchema.safeParse(manifest).error?.issues).toBeUndefined();
  const registration = {
    id: manifest.id,
    features: {
      notes: { surface: { label: 'Notes', state: emptyState() }, designation: 'notes', default: true },
      form: { settingsForm: component },
      parts: { settingsParts: { 'src/Cache.vue': component } },
    },
    settingsForms: { preferences: component },
    settingsParts: { parted: { 'src/Cache.vue': component, 'src/Backup.vue': component } },
    artifacts: [{ type: 'text', fe: { icon: component, component } }],
    blocks: [{ type: 'note', kind: 'input', fe: { component } }],
    appExtensions: { toolbar: component },
    textEditor: { tools: { extensions: { example: editorExtension }, popups: { suggestions: component }, isSuggestionActive } },
  } satisfies PackFERegistration;
  return { manifest, registration, component, getHeight, configure, isSuggestionActive };
}

describe('frontend declaration binding', () => {
  it('accepts the frontend facet without executing a component', () => {
    const { manifest, registration, component, getHeight, configure, isSuggestionActive } = fixture();
    expect(frontendBindingProblem(manifest, registration)).toBeUndefined();
    expect(configure).not.toHaveBeenCalled();
    expect(isSuggestionActive).not.toHaveBeenCalled();
    expect(component.render).not.toHaveBeenCalled();
    expect(getHeight).not.toHaveBeenCalled();
  });

  it.each([
    [
      'undeclared feature',
      (r: Record<string, unknown>) => {
        r.features = { ghost: {} };
      },
      'features',
    ],
    [
      'missing feature',
      (r: Record<string, unknown>) => {
        r.features = {};
      },
      'features',
    ],
    [
      'null features',
      (r: Record<string, unknown>) => {
        r.features = null;
      },
      'features',
    ],
    [
      'foreign role',
      (r: Record<string, unknown>) => {
        r.features = { ...(r.features as object), notes: { designation: 'other' } };
      },
      'designation',
    ],
    [
      'changed default',
      (r: Record<string, unknown>) => {
        r.features = { ...(r.features as object), notes: { designation: 'notes', default: false } };
      },
      'default',
    ],
    [
      'missing surface',
      (r: Record<string, unknown>) => {
        r.features = { ...(r.features as object), notes: { designation: 'notes', default: true } };
      },
      'surface',
    ],
    [
      'missing form',
      (r: Record<string, unknown>) => {
        (r.features as Record<string, unknown>).form = {};
      },
      'settingsForm',
    ],
    [
      'invalid form',
      (r: Record<string, unknown>) => {
        (r.features as Record<string, unknown>).form = { settingsForm: null };
      },
      'settingsForm',
    ],
    [
      'missing part of a feature’s page',
      (r: Record<string, unknown>) => {
        (r.features as Record<string, unknown>).parts = {};
      },
      'features.parts.settingsParts',
    ],
    [
      'foreign part of a feature’s page',
      (r: Record<string, unknown>) => {
        (r.features as Record<string, unknown>).parts = { settingsParts: { 'src/Cache.vue': {}, 'src/Other.vue': {} } };
      },
      'features.parts.settingsParts',
    ],
    [
      'part of a feature’s page that is no component',
      (r: Record<string, unknown>) => {
        (r.features as Record<string, unknown>).parts = { settingsParts: { 'src/Cache.vue': 'src/Cache.vue' } };
      },
      'features.parts.settingsParts',
    ],
    [
      'parts of a page that has none',
      (r: Record<string, unknown>) => {
        r.settingsParts = { ...(r.settingsParts as object), drawn: {} };
      },
      'settingsParts',
    ],
    [
      'missing part of a group’s page',
      (r: Record<string, unknown>) => {
        r.settingsParts = { parted: { 'src/Cache.vue': {} } };
      },
      'settingsParts.parted',
    ],
    [
      'null parts',
      (r: Record<string, unknown>) => {
        r.settingsParts = null;
      },
      'settingsParts',
    ],
    [
      'foreign form group',
      (r: Record<string, unknown>) => {
        r.settingsForms = { foreign: {} };
      },
      'settingsForms',
    ],
    [
      'null forms',
      (r: Record<string, unknown>) => {
        r.settingsForms = null;
      },
      'settingsForms',
    ],
    [
      'foreign artifact',
      (r: Record<string, unknown>) => {
        r.artifacts = [{ type: 'foreign' }];
      },
      'artifacts',
    ],
    [
      'missing artifact viewer',
      (r: Record<string, unknown>) => {
        r.artifacts = [{ type: 'text', fe: { icon: {} } }];
      },
      'artifacts.text.fe',
    ],
    [
      'changed block kind',
      (r: Record<string, unknown>) => {
        r.blocks = [{ type: 'note', kind: 'display' }];
      },
      'blocks.note.kind',
    ],
    [
      'missing block component',
      (r: Record<string, unknown>) => {
        r.blocks = [{ type: 'note', kind: 'input', fe: {} }];
      },
      'blocks.note.fe',
    ],
    [
      'foreign slot',
      (r: Record<string, unknown>) => {
        r.appExtensions = { other: {} };
      },
      'appExtensions',
    ],
    [
      'missing editor binding',
      (r: Record<string, unknown>) => {
        r.textEditor = undefined;
      },
      'textEditor',
    ],
    [
      'foreign editor group',
      (r: Record<string, unknown>) => {
        r.textEditor = { other: {} };
      },
      'textEditor',
    ],
    [
      'missing editor extension',
      (r: Record<string, unknown>) => {
        (r.textEditor as Record<string, Record<string, unknown>>).tools.extensions = {};
      },
      'textEditor.tools.extensions',
    ],
    [
      'wrong editor name',
      (r: Record<string, unknown>) => {
        (r.textEditor as Record<string, Record<string, unknown>>).tools.extensions = { example: Extension.create({ name: 'wrong' }) };
      },
      'textEditor.tools.extensions.example',
    ],
    [
      'invalid editor value',
      (r: Record<string, unknown>) => {
        (r.textEditor as Record<string, Record<string, unknown>>).tools.extensions = { example: { name: 'example' } };
      },
      'textEditor.tools.extensions.example',
    ],
    [
      'missing popup',
      (r: Record<string, unknown>) => {
        (r.textEditor as Record<string, Record<string, unknown>>).tools.popups = {};
      },
      'textEditor.tools.popups',
    ],
    [
      'invalid suggestion predicate',
      (r: Record<string, unknown>) => {
        (r.textEditor as Record<string, Record<string, unknown>>).tools.isSuggestionActive = {};
      },
      'textEditor.tools.isSuggestionActive',
    ],
    [
      'unsupported registration field',
      (r: Record<string, unknown>) => {
        r.commands = [];
      },
      'registration fields',
    ],
  ] as const)('refuses %s', (_name, mutate, expected) => {
    const { manifest, registration } = fixture();
    mutate(registration);
    expect(frontendBindingProblem(manifest, registration)).toContain(expected);
  });

  it('does not require a frontend binding for static DSL declarations', () => {
    const { manifest, registration } = fixture();
    delete manifest.extensions!.dsl!.notes.prefix;
    expect(frontendBindingProblem(manifest, registration)).toBeUndefined();
  });

  it('refuses editor bindings a manifest never declared', () => {
    expect(frontendBindingProblem({ id: 'empty' }, { textEditor: { undeclared: {} } })).toContain('textEditor');
  });
});

it('checks declared presentation and panes without resolving a component or predicate', () => {
  const { manifest, registration, component } = fixture();
  const declaration = manifest.features!.notes.surface!;
  Object.assign(declaration, {
    label: 'Notes',
    chrome: 'src/surface.ts#notesChrome',
    isPinned: true,
    icon: 'NotebookText',
    canvas: { routes: { list: 'src/list.vue', view: { entry: 'src/view.vue', load: 'lazy' } } },
    panel: 'src/panel.vue',
    chat: 'src/chat.vue',
    hotkeys: [{ action: 'open', global: false }],
    options: { headerClass: 'notes' },
    fallbackPanel: { label: 'Inspect', toggle: { type: 'INSPECT' }, isShown: 'src/predicate.ts#isShown' },
  });
  const isShown = vi.fn();
  Object.assign(registration.features.notes.surface, {
    chrome: { default: { label: 'Notes', target: 'list' } },
    icon: component,
    isPinned: true,
    canvas: { list: component, view: component },
    panel: component,
    chat: component,
    hotkeys: [{ action: 'open', global: false }],
    options: { headerClass: 'notes' },
    fallbackPanel: { label: 'Inspect', toggle: { type: 'INSPECT' }, isShown },
  });
  expect(frontendBindingProblem(manifest, registration)).toBeUndefined();
  expect(isShown).not.toHaveBeenCalled();
  expect(component.render).not.toHaveBeenCalled();
  const surface = registration.features.notes.surface as Record<string, unknown>;
  const changes: [string, unknown][] = [
    ['label', 'Wrong'],
    ['chrome', undefined],
    ['isPinned', false],
    ['icon', undefined],
    ['canvas', { list: component }],
    ['panel', undefined],
    ['chat', undefined],
    ['hotkeys', [{ action: 'other' }]],
    ['options', { headerClass: 'other' }],
    ['fallbackPanel', { label: 'Inspect', toggle: { type: 'OTHER' }, isShown }],
    ['undeclared', true],
  ];
  for (const [field, value] of changes) {
    const previous = surface[field];
    surface[field] = value;
    expect(frontendBindingProblem(manifest, registration), field).toContain(`surface.${field}`);
    if (previous === undefined) delete surface[field];
    else surface[field] = previous;
  }
  expect(frontendBindingProblem(manifest, registration)).toBeUndefined();
});

it('refuses a native replacement before granting resources and retains the accepted surface', () => {
  const component = { render: vi.fn() };
  const native = {
    id: 'native',
    features: {
      view: {
        description: 'Feature declaration fixture.',
        surface: { label: 'Native view', state: 'native/state', canvas: 'native/canvas' },
      },
    },
  };
  const registry = createNativeFrontendTestRegistry([native]);
  const registration = { id: 'native', features: { view: { surface: { label: 'Native view', state: emptyState(), canvas: component } } } };
  const [accepted] = registry.registerFixture(registration);
  native.features.view.surface.label = 'Mutated caller';
  expect(() =>
    registry.replaceFixture({
      ...registration,
      features: { view: { surface: { ...registration.features.view.surface, label: 'Changed binding' } } },
    }),
  ).toThrow('surface.label');
  expect(registry.getRegisteredSurfaces()).toEqual([accepted]);
  expect(component.render).not.toHaveBeenCalled();
});

it('owns editor names transactionally across native packs and retains accepted bindings on refusal', () => {
  const frontend = { textEditor: { tools: { extensions: { example: 'native/editor.ts#Example' } } } };
  const registry = createNativeFrontendTestRegistry([
    { id: 'first', ...frontend },
    { id: 'second', ...frontend },
  ]);
  const first = Extension.create({ name: 'example' });
  const second = Extension.create({ name: 'example' });
  registry.registerFixture({ id: 'first', textEditor: { tools: { extensions: { example: first } } } });
  expect(() => registry.registerFixture({ id: 'second', textEditor: { tools: { extensions: { example: second } } } })).toThrow(
    /first\/tools.*second\/tools/,
  );
  expect(registry.textEditor()).toHaveLength(1);
  expect(registry.textEditor()[0].binding.extensions!.example).toBe(first);
  const replacement = Extension.create({ name: 'wrong' });
  expect(() => registry.prepareFixture({ id: 'first', textEditor: { tools: { extensions: { example: replacement } } } }, true)).toThrow(
    'textEditor.tools.extensions.example',
  );
  expect(registry.textEditor()[0].binding.extensions!.example).toBe(first);
});

it('captures editor membership while preserving executable extension objects', () => {
  const registry = createNativeFrontendTestRegistry([
    {
      id: 'editor',
      textEditor: {
        tools: { extensions: { example: 'native/editor.ts#Example' } },
      },
    },
  ]);
  const extension = Extension.create({ name: 'example' });
  const extensions = { example: extension };
  const tools = { extensions };
  registry.registerFixture({ id: 'editor', textEditor: { tools } });
  extensions.example = Extension.create({ name: 'replacement' });
  tools.extensions = { example: Extension.create({ name: 'another' }) };
  expect(registry.textEditor()[0].binding.extensions!.example).toBe(extension);
  expect(Object.isFrozen(registry.textEditor()[0].binding.extensions)).toBe(true);
  expect(Object.isFrozen(extension)).toBe(false);
});

it('admits declared native artifacts, blocks and feature designations', () => {
  const { manifest, registration, component } = fixture();
  const packs = createNativeFrontendTestRegistry([
    {
      id: manifest.id,
      features: { notes: manifest.features!.notes, form: manifest.features!.form, parts: manifest.features!.parts },
      ...manifest.extensions,
      dslDefinitions: { notes: 'declare interface Foo {}' },
    },
  ]);
  packs.registerFixture(registration);
  expect(packs.designation('notes')).toBe('notes-pack/notes');
  expect(packs.artifact('text')?.fe?.component).toBe(component);
  expect(packs.block('note')?.fe?.component).toBe(component);
});

it('checks native declaration data before copying it or reading declarative accessors', () => {
  const declaration = { id: 'native' };
  const read = vi.fn(() => ({}));
  Object.defineProperty(declaration, 'blocks', { get: read, enumerable: true });
  const packs = createNativeFrontendTestRegistry();
  expect(() => packs.registerPackFE({ kind: 'native', declaration }, { id: 'native' })).toThrow('JSON data properties');
  expect(read).not.toHaveBeenCalled();
});
