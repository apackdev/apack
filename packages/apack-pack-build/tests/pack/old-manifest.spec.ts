// A pack's manifest in the words of a hand-written `apack.json`, which the app and the tools still read: a pack with
// every part, held to the schema they read it with.
import { parseManifest } from '@apackdev/pack-format';
import {
  defineArtifacts,
  defineBlocks,
  defineFeature,
  definePack,
  defineStep,
  entity,
  optional,
  relation,
  text,
  type Pack,
} from '@apackdev/sdk/define';
import { describePack, frontendModulesOf } from '@apackdev/sdk/framework';
import { state } from '@apackdev/state';
import { expect, it } from 'vitest';
import { oldManifest } from '../../src/pack/old-manifest.ts';

const root = '/packs/mine';
const fe = { nodeConfig: { icon: 'Stamp', category: 'action', connectionRules: { inputs: 1, outputs: 1 } } } as const;
const machine = state<{ data: { n: number } }, { type: 'RUN' }, { count: { args: object; answer: number } }>()({
  data: { n: 0 },
  on: { RUN: () => undefined },
  answers: { count: () => 1 },
});
const handled = { compile: () => ({}), decompile: () => ({}) };

const notes = defineFeature({
  description: 'Notes',
  entities: { Note: entity({ title: text({ default: '' }), body: optional(text()) }, { indexed: ['title'], search: { title: 2 } }) },
  relations: { mentions: relation() },
  roles: ['daily'],
  ranks: { importance: { types: ['Note'], relations: ['mentions'] } },
  settings: { greeting: text({ default: 'Hello' }), name: text({ default: '' }) },
  settingsLayout: [{ title: 'Words', fields: ['greeting'] }, { component: './Preview.vue' }],
  views: { all: () => [] },
  commands: { rename: () => null },
  projections: {},
  services: { count: () => 1 },
  surface: { label: 'Notes', icon: 'Notebook', page: './page.vue', opens: ['Note'], default: true },
  references: {
    types: { note: { category: 'notes', icon: 'Notebook', svgElements: [] } },
    categories: { notes: { label: 'Notes', icon: 'Notebook', useItems: './fe/use-notes.ts' } },
  },
  steps: {
    stamp: defineStep({
      node: { label: 'Stamp' },
      build: { compile: () => ({ entity: {}, relations: [] }), validate: () => [], getLabel: () => 'Stamp' },
      runtime: { handler: () => {}, isAsync: true },
      dsl: { primaryField: 'title' },
      fe: { ...fe, components: { form: './StampForm.vue' }, layout: './layout.ts' },
    }),
    pulse: defineStep({ node: { label: 'Pulse' }, trigger: { trackField: 'pulse', ...handled } as never, fe }),
  },
  artifacts: defineArtifacts({ page: { icon: 'File', fe: './PageArtifact.vue' }, plain: { icon: 'File' } }),
  blocks: defineBlocks({ ask: { kind: 'input', fe: './Ask.vue' }, aside: { generateAsideText: () => 'aside' } }),
});
const board = defineFeature({
  description: 'A board',
  designation: 'board',
  system: machine,
  surface: {
    label: 'Board',
    icon: 'Kanban',
    state: './fe/state.ts',
    canvas: { list: './fe/list.vue', card: './fe/card.vue' },
    panel: './fe/panel.vue',
    chrome: './fe/chrome.ts',
    fallbackPanel: { label: 'Inspect', toggle: { type: 'TOGGLE' }, isShown: './fe/is-shown.ts' },
  },
});
const pack: Pack = {
  file: `${root}/pack.ts`,
  definition: definePack({
    id: 'mine',
    name: 'Mine',
    hostVersion: '>=0.3.0',
    features: {
      notes: { ...notes, file: `${root}/src/features/notes/feature.ts` },
      board: { ...board, file: `${root}/src/features/board/feature.ts` },
    },
    settings: { shared: { title: 'Shared', fields: { name: text({ default: '' }) }, form: './src/shared.vue' } },
    content: {
      actions: './src/content/actions',
      notes: {
        path: './src/content/notes',
        onUserEdit: 'offer',
        format: { format: 'markdown-tree', entity: 'Note', identity: ['title'], fields: { title: { from: 'filename' } } },
      },
    },
    contentWriters: { Note: { write: () => 'Note-1' } as never },
    migrations: { pack: { '1.2.0': { description: 'Titles the untitled', up: () => {} } } },
    help: './src/help',
    dsl: { action: { entry: './src/defs/action.ts', targets: ['monaco'], prefix: 'action-' } },
    textEditor: { mentions: { extensions: { Mention: './src/mention.ts' }, popups: { List: './src/List.vue' } } },
    appExtensions: { welcome: './src/Welcome.vue' },
    build: { bundleUi: true, workers: { count: './src/count.worker.ts' } },
    onInit: () => {},
  }).definition as Pack['definition'],
};
const described = describePack(pack, { version: '1.2.0', license: 'MIT' });
const { manifest, entityDestinations, eventContracts } = oldManifest(root, pack, described, frontendModulesOf(pack));

it('is a manifest the app takes, plain data, with the definition itself in it', () => {
  expect(parseManifest(manifest).diagnostics).toEqual([]);
  expect(JSON.parse(JSON.stringify(manifest))).toEqual(manifest);
  expect(manifest.definition).toEqual(described);
});

it('names every file from the root of the pack, whichever file named it', () => {
  expect(manifest.features!.notes!.surface!.canvas).toBe('src/features/notes/page.vue');
  expect(manifest.features!.board!.surface!.canvas).toEqual({
    routes: { list: 'src/features/board/fe/list.vue', card: 'src/features/board/fe/card.vue' },
  });
  expect(manifest.extensions).toMatchObject({
    help: { path: 'src/help' },
    dsl: { action: { entry: 'src/defs/action.ts' } },
    settings: { shared: { form: 'src/shared.vue' } },
    steps: { stamp: { fe: { components: { form: 'src/features/notes/StampForm.vue' } } } },
  });
  expect(manifest.content!.sources).toMatchObject({ notes: { path: 'src/content/notes', format: 'notes' } });
  expect(manifest.build!.workers).toEqual({ count: 'src/count.worker.ts' });
});

it('says what is sent to which feature: each entity a surface opens, and what a system takes', () => {
  expect(entityDestinations).toEqual({ Note: 'notes' });
  expect(eventContracts).toEqual({
    notes: { surface: { receives: ['*'] } },
    board: {
      system: { incoming: expect.arrayContaining(['RUN', 'count', 'SEND_STATE']), outgoing: [], asks: { count: [] } },
      surface: { receives: ['*'] },
    },
  });
});
