// A pack's definition, read as data and as code. The manifest says everything of a pack that the app shows before any of
// the pack's code runs, and a registration is that same manifest with the code it speaks of.
import { state } from '@apackdev/state';
import { describe, expect, it, vi } from 'vitest';
import {
  bool,
  defineAction,
  defineArtifacts,
  defineBlocks,
  defineFeature,
  defineFlow,
  definePack,
  definePrompt,
  defineStep,
  entity,
  id,
  number,
  object,
  optional,
  relation,
  text,
  type AnyFeature,
  type Pack,
} from '../../src/define/index.ts';
import { _withDefinitionFiles } from '../../src/define/source.ts';
import { describePack, frontendModulesOf, iconsOf, PackDefinitionError } from '../../src/framework/describe.ts';
import { registrationOf } from '../../src/framework/registration.ts';
import { systemTakes } from '../../src/framework/system-takes.ts';

const Note = entity({ title: text({ default: 'Untitled' }), body: optional(text()) }, { indexed: ['title'], shortCode: 'NTE' });
const byId = ({ id }: { id: string }) => id;
const rename = async ({ title }: { title: string }) => title;
const search = ({ text }: { text: string }) => [{ id: text, title: text, open: { type: 'OPEN_ENTITY', id: text } }];
const stamp = defineStep({
  label: 'Stamp',
  icon: 'Stamp',
  description: 'Puts a stamp on it',
  params: { count: number({ default: 1 }) },
  output: { at: number() },
  run: ({ params }) => ({ at: params.count }),
});

const notes = defineFeature({
  description: 'Notes',
  entities: { Note },
  relations: { holds: relation({ acyclic: true }) },
  roles: ['daily'],
  settings: { greeting: text({ default: 'Hello', label: 'Greeting' }) },
  settingsLayout: [{ title: 'Words', fields: ['greeting'] }, { component: './Preview.vue' }],
  views: { byId },
  commands: { rename },
  search,
  surface: { label: 'Notes', icon: 'Notebook', page: './page.vue', opens: ['Note'], default: true },
  services: { count: () => 1 },
  flowEvents: { 'note.added': object({ note: id('Note'), title: text() }, { label: 'A note was added' }) },
  steps: { stamp },
  artifacts: defineArtifacts({ page: { icon: 'File', fe: './PageArtifact.vue' }, plain: { icon: 'File' } }),
  blocks: defineBlocks({ ask: { kind: 'input', fe: './Ask.vue' }, aside: { generateAsideText: () => 'aside' } }),
});
const machine = state<{ data: { n: number } }, { type: 'RUN' }, { count: { args: {}; answer: number } }>()({
  data: { n: 0 },
  on: { RUN: () => undefined },
  answers: { count: (_args, { data }) => data.n },
});
const attention = () => [{ id: 'a', reason: 'question' as const, title: 'A card', since: 0, open: { type: 'SHOW' } }];
const palette = [
  { id: 'dictate', title: 'Dictate', shortcut: 'cmd+r', everywhere: true, event: { type: 'START' }, released: { type: 'STOP' } },
] as const;
const board = defineFeature({
  description: 'A board',
  system: machine,
  attention,
  surface: {
    label: 'Board',
    icon: 'Kanban',
    state: './fe/state.ts',
    canvas: { list: './fe/list.vue', card: './fe/card.vue' },
    chrome: './fe/chrome.ts',
    palette,
  },
  designation: 'board',
});
const onInit = vi.fn();
const notify = defineAction({
  id: 'notify',
  label: 'Notify',
  description: 'Shows a notice',
  category: 'Reach me',
  params: { title: text() },
  output: { shown: bool() },
  run({ params }) {
    return { shown: params.title.length > 0 };
  },
});
const summary = definePrompt({ id: 'summary', label: 'Summary', run: () => 'Summarise this' });
const moved = { description: 'Moves the rows', up: () => {} };
const greet = defineFlow({ id: 'greet', label: 'Greet', triggers: [{ id: 'start', on: { event: 'app.started' }, steps: [] }] });
const pack = definePack({
  id: 'mine',
  name: 'Mine',
  features: { notes, board },
  settings: { shared: { title: 'Shared', fields: { name: text({ default: '' }) }, form: './shared.vue' } },
  scripts: [notify, summary],
  flows: [greet],
  documents: './pages',
  content: {
    pages: {
      path: './content/pages',
      format: { format: 'markdown-tree', entity: 'Note', identity: ['title'], tree: { relKind: 'contains' } },
    },
  },
  migrations: { pack: { '1.2.0': { description: 'Titles the untitled', up: () => {} } } },
  onInit,
});
const manifest = describePack(pack, { version: '1.2.0', license: 'MIT' });

/** What keeps a pack from being described, each as its author reads it */
function problemsOf(pack: Pack): readonly string[] {
  try {
    describePack(pack, { version: '1.0.0' });
  } catch (error) {
    if (error instanceof PackDefinitionError) return error.problems;
    throw error;
  }
  return [];
}

describe('describePack', () => {
  it('says everything the pack has, with names where there is code', () => {
    expect(manifest).toEqual({
      id: 'mine',
      name: 'Mine',
      version: '1.2.0',
      license: 'MIT',
      features: {
        notes: {
          description: 'Notes',
          entities: {
            Note: {
              required: ['title'],
              shortCode: 'NTE',
              indexes: ['title'],
              fields: { title: { type: 'string' }, body: { type: 'string', optional: true } },
              defaults: { title: 'Untitled' },
            },
          },
          relations: { holds: { acyclic: true } },
          roles: ['daily'],
          settings: {
            title: 'Notes',
            schema: {
              type: 'object',
              required: ['greeting'],
              additionalProperties: false,
              properties: { greeting: { type: 'string', title: 'Greeting' } },
            },
            defaults: { greeting: 'Hello' },
            layout: [{ title: 'Words', fields: ['greeting'] }, { component: './Preview.vue' }],
          },
          views: ['byId'],
          commands: ['rename'],
          search: true,
          surface: { label: 'Notes', icon: 'Notebook', default: true, opens: ['Note'], page: true },
          services: ['count'],
          flowEvents: {
            'note.added': {
              title: 'A note was added',
              type: 'object',
              properties: { note: { 'type': 'string', 'x-entity': ['Note'] }, title: { type: 'string' } },
              required: ['note', 'title'],
              additionalProperties: false,
            },
          },
          steps: {
            stamp: {
              label: 'Stamp',
              icon: 'Stamp',
              description: 'Puts a stamp on it',
              params: { type: 'object', properties: { count: { type: 'number', default: 1 } } },
              output: { type: 'object', properties: { at: { type: 'number' } }, required: ['at'], additionalProperties: false },
            },
          },
          artifacts: { page: { icon: 'File', fe: true }, plain: { icon: 'File' } },
          blocks: { ask: { kind: 'input', fe: true }, aside: { generateAsideText: true } },
        },
        board: {
          description: 'A board',
          designation: 'board',
          system: true,
          attention: true,
          surface: {
            label: 'Board',
            icon: 'Kanban',
            palette,
            canvas: ['list', 'card'],
            chrome: true,
          },
        },
      },
      settings: {
        shared: {
          title: 'Shared',
          schema: { type: 'object', required: ['name'], additionalProperties: false, properties: { name: { type: 'string' } } },
          defaults: { name: '' },
          form: true,
        },
      },
      scripts: [
        {
          id: 'notify',
          kind: 'action',
          label: 'Notify',
          description: 'Shows a notice',
          category: 'Reach me',
          params: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] },
          output: { type: 'object', properties: { shown: { type: 'boolean' } }, required: ['shown'], additionalProperties: false },
          code: 'return { shown: params.title.length > 0 };',
        },
        {
          id: 'summary',
          kind: 'prompt',
          label: 'Summary',
          category: 'General',
          params: { type: 'object', properties: {} },
          code: expect.stringMatching(/^return .Summarise this.;$/),
        },
      ],
      flows: [{ id: 'greet', label: 'Greet' }],
      documents: true,
      content: { pages: { entities: ['Note'], identity: ['title'], relKind: 'contains' } },
      migrations: { pack: { '1.2.0': 'Titles the untitled' } },
    });
  });

  it("names a feature's settings after its surface, or else after the feature", () => {
    const sourceControl = defineFeature({ description: 'Git', settings: { autoFetch: bool({ default: true }) } });
    const { features } = describePack(definePack({ id: 'mine', name: 'Mine', features: { notes, sourceControl } }), { version: '1.0.0' });
    expect(features.sourceControl.settings).toMatchObject({ title: 'Source control' });
    expect(features.notes.settings).toMatchObject({ title: 'Notes' });
  });

  it('is plain data: what is read back from a file is what was written', () => {
    expect(JSON.parse(JSON.stringify(manifest))).toEqual(manifest);
  });

  it('refuses a script whose text would mean something else in the hands of a user who edits it', () => {
    const wrong = defineAction({ id: 'wrong', label: 'Wrong', run: (scope) => scope.params });
    const withWrong = definePack({ id: 'mine', name: 'Mine', features: {}, scripts: [wrong] });
    expect(() => describePack(withWrong, { version: '1.0.0' })).toThrow(
      'The script "wrong" has to be written as `run({ params, services }) { … }`',
    );
  });

  it('refuses two scripts or flows with one id, naming both: asked for by that id, one would never be found', () => {
    const twice = definePack({
      id: 'mine',
      name: 'Mine',
      features: {},
      scripts: [notify, summary, { ...summary, id: 'notify', label: 'Tell me' }],
      flows: [greet, { ...greet, label: 'Greet again' }],
    });
    expect(() => describePack(twice, { version: '1.0.0' })).toThrow(
      [
        'Pack "mine" is not right yet:',
        '  The script "notify" is declared twice: scripts[0] ("Notify"), scripts[2] ("Tell me")',
        '  The flow "greet" is declared twice: flows[0] ("Greet"), flows[1] ("Greet again")',
      ].join('\n'),
    );
  });

  it('refuses a name that a ref, a file or a script can not hold, saying what one is made of', () => {
    const named = definePack({
      id: 'My pack',
      name: 'Mine',
      features: {
        'chat-logs': defineFeature({
          description: 'x',
          entities: { Note },
          services: { 'send mail': () => {} },
          steps: { 'Stamp it': stamp },
          artifacts: { 'a/b': { icon: 'File' }, cost_update: { icon: 'File' } },
          blocks: { '2nd': {} },
          references: {
            types: { 'daily note': { category: 'My notes', icon: 'File', svgElements: [] } },
            categories: { 'My notes': { label: 'Notes', icon: 'File', useItems: './items.ts' } },
          },
        }),
      },
      settings: { 'the-look': { title: 'Look', fields: { dark: bool({ default: true }) } } },
      scripts: [{ ...summary, id: 'Sum_up' }],
      flows: [{ ...greet, id: 'say/hello' }],
      content: { 'Old notes': { path: './notes', format: { format: 'json', entity: 'Note', identity: ['title'] } } },
      migrations: { pack: { '1.2.0': moved, '1.2.3.4': moved }, app: { '-1.0.0': moved } },
    });
    expect(problemsOf(named)).toEqual([
      'The pack "My pack" has to be named in small letters, digits and dashes, a letter first',
      'The feature "chat-logs" has to be named in letters and digits, a small letter first',
      'The service "send mail" has to be named in letters and digits, a letter first',
      'The step "Stamp it" has to be named in small letters, digits and dashes, a letter first',
      'The artifact "a/b" has to be named in small letters, digits, dashes and underscores, a letter first',
      'The block "2nd" has to be named in small letters, digits, dashes and underscores, a letter first',
      'The reference type "daily note" has to be named in small letters, digits, dashes and underscores, a letter first',
      'The reference category "My notes" has to be named in small letters, digits, dashes and underscores, a letter first',
      'The settings group "the-look" has to be named in letters and digits, a small letter first',
      'The script "Sum_up" has to be named in small letters, digits and dashes, a letter first',
      'The flow "say/hello" has to be named in small letters, digits and dashes, a letter first',
      'The kind of content "Old notes" has to be named in small letters, digits and dashes, a letter first',
      'The migration "1.2.3.4" has to be named after the version it comes with, as 1.2.0 is',
      'The migration "-1.0.0" has to be named after the version it comes with, as 1.2.0 is',
    ]);
  });

  it('refuses a service that every pack has already, and the id of the app', () => {
    const taking = defineFeature({ description: 'x', services: { logger: {}, repository: {} } });
    expect(problemsOf(definePack({ id: 'host', name: 'Mine', features: { taking } }))).toEqual([
      'The pack "host" is the app itself: pick another id',
      'The service "logger" is the app\'s own, and every pack has it: take it out of features.taking.services',
    ]);
  });

  it('refuses a part that speaks of another one which is not there, or can not be used as it says', () => {
    const types = { note: { category: 'papers', icon: 'File', svgElements: [] } } as const;
    const Kept = entity({ title: text() }, { changeOrder: true });
    const index = { from: ['Note', 'Kept', 'Prompt'], apply: () => {} };
    const loose = defineFeature({
      description: 'x',
      entities: { Note, Kept },
      references: { types, categories: { notes: { label: 'Notes', icon: 'File', useItems: './items.ts' } } },
      projections: { index },
    });
    const pack = definePack({
      id: 'mine',
      name: 'Mine',
      features: { loose },
      settings: {
        // @ts-expect-error as the types say too, which a build doesn't read
        shared: { title: 'Shared', fields: { size: text({ default: 'M' }) }, layout: [{ title: 'Looks', fields: ['size', 'sise'] }] },
      },
      content: {
        papers: { path: './papers', format: { format: 'json', entity: ['Note', 'Nota'], identity: ['title'] } },
      },
    });
    expect(problemsOf(pack)).toEqual([
      "content.papers becomes Nota, an entity the pack doesn't store",
      'features.loose.references.types.note is in the category "papers", which isn\'t there',
      'settings.shared.layout[0] shows "sise", which is no setting of it',
      "features.loose.projections.index is made from Note, whose changes aren't kept in order: give it `changeOrder: true`",
      "features.loose.projections.index is made from Prompt, an entity the pack doesn't store",
    ]);
  });

  it('refuses a flow that names what its pack does not have, and leaves what it names of another pack to the app', () => {
    const lost = defineFlow({
      id: 'lost',
      label: 'Lost',
      triggers: [
        {
          id: 'start',
          on: { event: 'app.started' },
          steps: [
            { id: 'right', type: 'action', action: 'mine/notify' },
            { id: 'stamped', type: 'mine/stamp' },
            { id: 'another', type: 'action', action: 'other/notify' },
            { id: 'written', type: 'action', code: 'return 1' },
            { id: 'bare', type: 'action', action: 'notify' },
            { id: 'asked', type: 'model', prompt: 'mine/notify' },
            { id: 'marked', type: 'mine/stmp' },
            {
              id: 'either',
              type: 'branch',
              branches: [{ when: { code: 'event.title' }, steps: [{ id: 'on', type: 'run-flow', flow: 'mine/gret' }] }],
              else: [{ id: 'told', type: 'action', action: 'mine/notfy' }],
            },
          ],
        },
      ],
    });
    const parts = { id: 'mine', name: 'Mine', features: { notes }, flows: [greet, lost] };
    expect(problemsOf(definePack({ ...parts, scripts: [notify, summary] }))).toEqual([
      'The flow "lost" names the action "notify" in its step "bare", and the pack has mine/notify',
      'The flow "lost" names the prompt "mine/notify" in its step "asked", and the pack has mine/summary',
      'The flow "lost" names the kind of step "mine/stmp" in its step "marked", and the pack has mine/stamp',
      'The flow "lost" names the flow "mine/gret" in its step "on", and the pack has mine/greet, mine/lost',
      'The flow "lost" names the action "mine/notfy" in its step "told", and the pack has mine/notify',
    ]);
    expect(problemsOf(definePack({ ...parts, scripts: [notify] }))).toContain(
      'The flow "lost" names the prompt "mine/notify" in its step "asked", and the pack has none',
    );
  });

  it('refuses whatever else the parts of a pack share one set of names for', () => {
    const palette = [
      { id: 'new', title: 'New note', event: { type: 'NEW' } },
      { id: 'new', title: 'New list', event: { type: 'NEW_LIST' } },
    ];
    const extensions = { extensions: { mention: './mention.ts' } } as const;
    const twin = defineFeature({
      ...notes.definition,
      settingsLayout: [{ fields: ['greeting'] }, { title: 'Again', component: './Greeting.vue', fields: ['greeting'] }],
      surface: { label: 'Twin', icon: 'Notebook', page: './page.vue', opens: ['Note'], default: true, palette },
    });
    type Answers = { rename: { args: {}; answer: void }; search: { args: {}; answer: void } };
    const answering = state<{}, never, Answers>()({ answers: { rename: () => undefined, search: () => undefined } });
    const clashing = definePack({
      id: 'mine',
      name: 'Mine',
      features: {
        notes,
        twin,
        board,
        other: defineFeature({ description: 'x', designation: 'board', system: answering, commands: { rename }, search }),
        both: defineFeature({ description: 'x', commands: { search }, views: { attention }, search, attention }),
      },
      textEditor: { first: extensions, second: extensions },
    });
    // Every one of them and nothing else: "greeting" is a setting of both features, and each has its own
    expect(problemsOf(clashing)).toEqual([
      'The entity "Note" is declared twice: features.notes.entities, features.twin.entities',
      'The relation "holds" is declared twice: features.notes.relations, features.twin.relations',
      'The role "daily" is declared twice: features.notes.roles, features.twin.roles',
      'The service "count" is declared twice: features.notes.services, features.twin.services',
      'The flow event "note.added" is declared twice: features.notes.flowEvents, features.twin.flowEvents',
      'The step "stamp" is declared twice: features.notes.steps, features.twin.steps',
      'The artifact "page" is declared twice: features.notes.artifacts, features.twin.artifacts',
      'The artifact "plain" is declared twice: features.notes.artifacts, features.twin.artifacts',
      'The block "ask" is declared twice: features.notes.blocks, features.twin.blocks',
      'The block "aside" is declared twice: features.notes.blocks, features.twin.blocks',
      'The surface that opens first is declared twice: features.notes, features.twin',
      'The surface that opens a Note is declared twice: features.notes, features.twin',
      'The palette entry "new" of twin is declared twice: features.twin.surface.palette[0] ("New note"), features.twin.surface.palette[1] ("New list")',
      'The designation "board" is declared twice: features.board, features.other',
      'The ask "search" of both is answered twice: features.both.search, features.both.commands',
      'The view "attention" of both is declared twice: features.both.attention, features.both.views',
      'The setting "greeting" of twin is shown twice: features.twin.settingsLayout[0], features.twin.settingsLayout[1]',
      'The text editor\'s extension "mention" is declared twice: textEditor.first.extensions, textEditor.second.extensions',
      'The ask "rename" of other is answered twice: features.other.commands, features.other.system',
      'The ask "search" of other is answered twice: features.other.search, features.other.system',
    ]);
  });
});

describe("the icon of a feature's settings", () => {
  const settings = { greeting: text({ default: 'Hello' }) };
  const surface = { label: 'Words', icon: 'Notebook', page: './page.vue' } as const;
  const withWords = (words: AnyFeature) => definePack({ id: 'mine', name: 'Mine', features: { words } });

  it('is named by a feature without a surface, and is among those the frontend carries', () => {
    const described = describePack(withWords(defineFeature({ description: 'x', settings, settingsIcon: 'Bot' })), { version: '1.0.0' });
    expect(described.features.words?.settings?.icon).toBe('Bot');
    expect(iconsOf(described)).toEqual(['Bot']);
  });

  it('is the surface’s where there is one, so a second is refused', () => {
    expect(problemsOf(withWords(defineFeature({ description: 'x', settings, surface })))).toEqual([]);
    expect(problemsOf(withWords(defineFeature({ description: 'x', settings, surface, settingsIcon: 'Bot' })))).toEqual([
      'The icon of the settings of words is declared twice: features.words.surface, features.words.settingsIcon',
    ]);
  });
});

describe('frontendModulesOf', () => {
  it('lists every module by where it is named', () => {
    expect(frontendModulesOf(pack).map(({ at, path }) => [at.join('.'), path])).toEqual([
      ['features.notes.settings.parts../Preview.vue', './Preview.vue'],
      ['features.notes.surface.page', './page.vue'],
      ['features.notes.artifacts.page', './PageArtifact.vue'],
      ['features.notes.blocks.ask', './Ask.vue'],
      ['features.board.surface.state', './fe/state.ts'],
      ['features.board.surface.canvas.list', './fe/list.vue'],
      ['features.board.surface.canvas.card', './fe/card.vue'],
      ['features.board.surface.chrome', './fe/chrome.ts'],
      ['settings.shared.form', './shared.vue'],
    ]);
  });

  it('has a window load what it draws when it draws it, but for what it draws as it starts', () => {
    const chat = defineFeature({
      description: 'A chat',
      settings: { name: text({ default: '' }) },
      settingsForm: './settings.vue',
      surface: {
        label: 'Chat',
        icon: 'X',
        state: './state.ts',
        chrome: './chrome.ts',
        canvas: { list: './list.vue' },
        panel: './panel.vue',
        chat: './chat.vue',
      },
      artifacts: defineArtifacts({ page: { icon: 'File', fe: './Artifact.vue' } }),
      blocks: defineBlocks({ ask: { fe: './Block.vue' } }),
    });
    const drawn = definePack({
      id: 'x',
      name: 'X',
      features: { chat, notes: defineFeature({ description: 'x', surface: { label: 'X', icon: 'X', page: './page.vue' } }) },
      textEditor: { mentions: { extensions: { mention: './mention.ts' }, popups: { list: './popup.vue' } } },
      appExtensions: { welcome: './Welcome.vue' },
    });
    const byLoad = Map.groupBy(frontendModulesOf(drawn), ({ onDemand }) => onDemand);
    const paths = (onDemand: boolean) => (byLoad.get(onDemand) ?? []).map(({ path }) => path).sort();
    expect(paths(true)).toEqual(['./Artifact.vue', './Welcome.vue', './list.vue', './page.vue', './panel.vue', './settings.vue'].sort());
    expect(paths(false)).toEqual(['./Block.vue', './chat.vue', './chrome.ts', './mention.ts', './popup.vue', './state.ts'].sort());
  });

  it('says which file each path is from, while a build reads the definition', () => {
    let file = '/pack/artifacts/page.ts';
    const read = _withDefinitionFiles(
      () => file,
      () => {
        const artifacts = defineArtifacts({ page: { icon: 'File', fe: './Page.vue' } });
        file = '/pack/features/x/feature.ts';
        const feature = defineFeature({ description: 'x', artifacts, surface: { label: 'X', icon: 'X', page: './page.vue' } });
        file = '/pack/pack.ts';
        return definePack({ id: 'x', name: 'X', features: { x: feature }, appExtensions: { welcome: './Welcome.vue' } });
      },
    );
    expect(frontendModulesOf(read).map(({ path, file }) => [path, file])).toEqual([
      ['./page.vue', '/pack/features/x/feature.ts'],
      ['./Page.vue', '/pack/artifacts/page.ts'],
      ['./Welcome.vue', '/pack/pack.ts'],
    ]);
  });
});

describe('registrationOf', () => {
  it('registers what the manifest says with the code of the definition', () => {
    const registration = registrationOf(pack, manifest);
    expect(registration.scripts).toEqual(manifest.scripts);
    expect(registration.flows).toEqual([greet]);
    expect(registration.features!.notes!.flowEvents).toEqual(manifest.features.notes!.flowEvents);
    expect(registration).toMatchObject({
      id: 'mine',
      ears: {
        entities: { Note: 'Note' },
        relKinds: { HOLDS: 'holds' },
        roles: { DAILY: 'daily' },
        rowRules: { Note: { required: ['title'], shortCode: 'NTE' } },
        relationRules: { holds: { acyclic: true } },
        defaults: { Note: { title: 'Untitled' } },
      },
      blocks: [
        { type: 'ask', kind: 'input' },
        { type: 'aside', kind: 'display' },
      ],
      steps: { stamp },
      migrations: { pack: [{ target: '1.2.0', description: 'Titles the untitled' }], app: [] },
    });
    expect(registration.ears?.rowRules?.Note, 'a rule of the database is no place for what a row starts as').not.toHaveProperty('defaults');
    expect(registration.features?.board).toMatchObject({ designation: 'board' });
    expect(registration.features?.board?.system).toBe(machine);
    expect(registration.lifecycle?.onInit).toBe(onInit);
  });

  it('hands over the functions an author wrote as they are: a command that is `async` is run as one', () => {
    const { features } = registrationOf(pack, manifest);
    expect(features?.notes?.commands?.rename?.run).toBe(rename);
    expect(features?.notes?.views?.byId).toBe(byId);
  });

  it('has the window ask for what a feature finds as for any command, and follow what needs a person as any view', () => {
    const { features } = registrationOf(pack, manifest);
    expect(features?.notes?.commands?.search?.run).toBe(search);
    expect(features?.board?.views?.attention).toBe(attention);
  });

  it('refuses code that came with the manifest of another build, naming what one has and the other has not', () => {
    const without = { ...manifest, features: { ...manifest.features, notes: { ...manifest.features.notes!, commands: undefined } } };
    expect(() => registrationOf(pack, without)).toThrow("has features.notes.commands.rename, and doesn't say so");
    const withMore = { ...manifest, features: { ...manifest.features, notes: { ...manifest.features.notes!, views: ['byId', 'all'] } } };
    expect(() => registrationOf(pack, withMore)).toThrow("says it has features.notes.views.all, and its code doesn't");
    const searched = { ...manifest, features: { ...manifest.features, board: { ...manifest.features.board!, search: true as const } } };
    expect(() => registrationOf(pack, searched)).toThrow("says it has features.board.search, and its code doesn't");
    expect(() => registrationOf(pack, { ...manifest, id: 'other' })).toThrow('"mine" came with the manifest of "other"');
  });
});

describe('systemTakes', () => {
  it('reads what a machine takes from others out of every state it can be in', () => {
    type Asks = { stop: { args: {}; answer: void } };
    const nested = state<
      { data: { n: number }; states: { idle: {}; busy: { states: { deep: {} } } } },
      { type: 'START' } | { type: 'PAUSE' } | { type: 'DEEP' },
      Asks
    >()({
      data: { n: 0 },
      initial: 'idle',
      states: {
        idle: { on: { START: () => ({ at: 'busy' }) } },
        busy: {
          initial: 'deep',
          on: { PAUSE: () => ({ at: 'idle' }) },
          answers: { stop: () => undefined },
          states: { deep: { on: { DEEP: () => undefined } } },
        },
      },
    });
    const taken = systemTakes(nested);
    expect(taken).toEqual(expect.arrayContaining(['START', 'PAUSE', 'DEEP']));
    expect(taken, 'an ask is asked, not told').not.toContain('stop');
    // What the app tells every system isn't something each has to say it hears
    expect(taken).toContain('SEND_STATE');
  });
});
