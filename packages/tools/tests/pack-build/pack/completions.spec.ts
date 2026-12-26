// What an editor offers where a pack names its data and its features. A type can take and refuse all the right things
// and offer nothing (`packages/sdk/TYPED-EARS.md`, "Two repairs that don't work"), which no type check sees, so each
// position is asked of the language service. The doors are those of the SDK's `mini`, which are as a build writes them.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { definePack, type PaletteEntry } from '@apackdev/sdk/define';
import { describePack, frontendModulesOf } from '@apackdev/sdk/framework';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';
import { notes } from '../../../../sdk/tests/generated/mini/src/features/notes/feature.ts';
import { FRONTEND_ENTRY } from '@apackdev/pack-format';
import { frontendModules } from '../../../src/pack-build/pack/frontend.ts';

const SDK = path.join(import.meta.dirname, '../../../../sdk');
const MINI = path.join(SDK, 'tests/generated/mini');

/** `|name|` marks a position, and what is offered there goes by that name below */
const SOURCE = `
import { create, get, getField, link, newId, query, unlink, unlinkAll, update, upsert } from './__generated__/ears.ts';
import { ask, broadcast, tell } from './__generated__/events.ts';
import { defineFeature, definePack, entity, number, text, type IdOf } from '../../../../src/define/index.ts';
declare const note: IdOf<'Note'>;

query.of('|query|');
query.ofTypes(['|ofTypes|']);
query.allEntities().ofType('|ofType|');
newId('|newId|');
create('|created|', { title: 'x' });
upsert('|upserted|', { id: note });
query.ids(note).out('mentions', '|out|');
query.ids(note).in('mentions', '|in|');
query.ids(note).outEdges('mentions', '|outEdges|');
query.ids(note).inEdges('mentions', '|inEdges|');
query.ids(note).ancestors('mentions', '|ancestors|');
query.ids(note).descendants('mentions', '|descendants|');

query.of('Note').all(['|all|']);
query.of('Note').first(['|first|']);
query.ids(note).out('mentions', 'Note').all(['|outAll|']);
query.of('Note').where('|where|', 'x');
query.of('Note').orderBy('|orderBy|');
query.of('Note').groupBy('|groupBy|');
query.of('Note').groupCounts('|groupCounts|');
query.of('Note').search('x').hits({ fields: ['|hitsFields|'] });
getField(note, '|getField|');
get(note)!.|got|title;
query.ids(note).first()!.|row|title;
query.of('Note').all()[0]!.|rows|title;
query.of('Note').filter((row) => row.|filtered|title === 'x');

create('Note', { |create| });
upsert('Note', { |upsert| });
update(note, { |update| });

query.ids(note).out('|outKind|');
query.ids(note).in('|inKind|');
query.ids(note).outEdges('|outEdgesKind|');
query.ids(note).inEdges('|inEdgesKind|');
query.ids(note).ancestors('|ancestorsKind|');
query.ids(note).descendants('|descendantsKind|');
query.of('Note').hasLink({ relKinds: ['|hasLinkKind|'] });
query.of('Note').hasNoLink({ relKinds: ['|hasNoLinkKind|'] });
link(note, '|linkKind|', note);
unlink(note, '|unlinkKind|', note);
unlinkAll(note, '|unlinkAllKind|');

query.ids(note).descendants('mentions', undefined, { |walkOption| });
query.of('Note').hasLink({ dir: '|linkDirection|' });
link(note, 'follows', note, { |weightedLinkOption| });
link(note, 'mentions', note, { |linkOption| });

tell('|system|', { type: 'NOTE.CLOSE' });
tell('notes', { type: '|event|' });
broadcast('notes', { type: '|surfaceEvent|' });
void ask('notes', '|ask|');
void ask('notes', 'rename', { |askArgument| });

const Card = entity({ title: text() });
const settings = { size: number({ default: 1 }), tone: text({ default: '' }) };
defineFeature({ description: 'x', |featurePart| });
defineFeature({ description: 'x', settings, settingsLayout: [{ title: 'Looks', fields: ['|settingsLayout|'] }] });
defineFeature({ description: 'x', entities: { Card }, surface: { label: 'X', icon: 'File', page: './page.vue', opens: ['|opens|'] } });
defineFeature({ description: 'x', surface: { label: 'X', page: './page.vue', icon: '|icon|' } });
definePack({ id: 'x', name: 'X', features: {}, settings: { card: { title: 'Card', fields: settings, layout: [{ fields: ['|groupLayout|'] }] } } });

query.of('Note').where('titel', 'x');
update(note, { pinnd: true });
link(note, 'mentons', note);
`;

/** What the notes put in the palette. Their machine hears `TAB.OPEN`, and holds `open` and `filter.tag` */
const PALETTE: PaletteEntry[] = [
  { id: 'again', title: 'Open the first tab', when: 'open', event: { type: 'TAB.OPEN', tab: 'first' } },
  { id: 'filtered', title: 'Open the first with that tag', when: 'filter.tag', event: { type: 'TAB.OPEN', tab: 'first' } },
  { id: 'unheld', title: 'Asks after what it does not hold', when: 'opn', event: { type: 'TAB.OPEN', tab: 'first' } },
  { id: 'unheld-inside', title: 'Asks for that in what it holds', when: 'filter.tga', event: { type: 'TAB.OPEN', tab: 'first' } },
  { id: 'unheard', title: 'Sends what it does not hear', event: { type: 'TAB.OPNE' } },
  {
    id: 'held',
    title: 'Sends that once its keys are let go of',
    event: { type: 'TAB.OPEN', tab: 'first' },
    released: { type: 'TAB.SHUT' },
  },
];

const NAMES = [
  'query',
  'ofTypes',
  'ofType',
  'newId',
  'created',
  'upserted',
  'out',
  'in',
  'outEdges',
  'inEdges',
  'ancestors',
  'descendants',
];
const READS = [
  'all',
  'first',
  'outAll',
  'where',
  'orderBy',
  'groupBy',
  'groupCounts',
  'hitsFields',
  'getField',
  'got',
  'row',
  'rows',
  'filtered',
];
const WRITES = ['create', 'upsert', 'update'];
const KINDS = [
  'outKind',
  'inKind',
  'outEdgesKind',
  'inEdgesKind',
  'ancestorsKind',
  'descendantsKind',
  'hasLinkKind',
  'hasNoLinkKind',
  'linkKind',
  'unlinkKind',
  'unlinkAllKind',
];

const offered = new Map<string, string[]>();
let problems: string[];
/** Those of the frontend's entry alone */
let entryProblems: string[];

/** The entry of the frontend of a pack with those notes, as a build writes it and the pack's own type check reads it */
function frontendEntry(): string {
  const { definition } = notes;
  // Its type says that it puts nothing in the palette
  const surface = { ...definition.surface!, palette: PALETTE } as unknown as typeof definition.surface;
  const file = path.join(MINI, 'src/features/notes/feature.ts');
  const pack = definePack({ id: 'mini', name: 'Mini', features: { notes: { definition: { ...definition, surface }, file } } });
  // The SDK's own specs import its source, which has no package name there
  return frontendModules(MINI, describePack(pack, { version: '1.0.0' }), frontendModulesOf(pack))[FRONTEND_ENTRY].replaceAll(
    /'@apackdev\/sdk\/(\w+)'/g,
    "'../../../../../src/$1/index.ts'",
  );
}

beforeAll(() => {
  const file = path.join(MINI, 'src/completions.ts');
  const entry = path.join(MINI, FRONTEND_ENTRY);
  const components = path.join(MINI, 'src/components.d.ts');
  const positions = new Map<string, number>();
  let marks = 0;
  const text = SOURCE.replace(/\|(\w+)\|/g, (mark, name: string, at: number) => {
    positions.set(name, at - marks);
    marks += mark.length;
    return '';
  });
  const { options } = ts.getParsedCommandLineOfConfigFile(
    path.join(SDK, 'tsconfig.json'),
    {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} },
  )!;
  const written = new Map([
    [file, text],
    [entry, frontendEntry()],
    [components, "declare module '*.vue' { const component: import('vue').Component; export default component; }"],
  ]);
  const read = (name: string) => written.get(name) ?? (fs.existsSync(name) ? fs.readFileSync(name, 'utf8') : undefined);
  const service = ts.createLanguageService({
    ...ts.sys,
    useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
    getCurrentDirectory: () => SDK,
    getCompilationSettings: () => options,
    getDefaultLibFileName: ts.getDefaultLibFilePath,
    getScriptFileNames: () => [...written.keys()],
    getScriptVersion: () => '1',
    getScriptSnapshot: (name) => {
      const source = read(name);
      return source === undefined ? undefined : ts.ScriptSnapshot.fromString(source);
    },
    fileExists: (name) => written.has(name) || fs.existsSync(name),
    readFile: read,
  });
  const named: readonly string[] = [ts.ScriptElementKind.string, ts.ScriptElementKind.memberVariableElement];
  for (const [name, position] of positions) {
    const entries = service.getCompletionsAtPosition(file, position, {})?.entries ?? [];
    offered.set(
      name,
      entries.filter((entry) => named.includes(entry.kind)).map((entry) => entry.name),
    );
  }
  const problemsIn = (name: string) =>
    service.getSemanticDiagnostics(name).map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, ' '));
  entryProblems = problemsIn(entry);
  problems = [...problemsIn(file), ...entryProblems];
});

/** The positions of `at` that don't offer every one of `names` */
const without = (at: readonly string[], names: readonly string[]) =>
  at.filter((position) => !names.every((name) => offered.get(position)!.includes(name)));
/** The positions of `at` that offer `name` */
const offering = (at: readonly string[], name: string) => at.filter((position) => offered.get(position)!.includes(name));

describe('an editor offers', () => {
  it('the entities a pack may name', () => {
    expect(without(NAMES, ['Memo', 'Note'])).toEqual([]);
    expect(offering(NAMES, 'Relation'), 'a relation is no entity').toEqual([]);
  });

  it("an entity's fields where one is read, and those a pack may write where one is written", () => {
    expect(without(READS, ['title', 'pinned', 'createdAt'])).toEqual([]);
    expect(without(WRITES, ['title', 'pinned'])).toEqual([]);
    expect(offered.get('update'), 'the data writes this').not.toContain('createdAt');
    expect(offered.get('create')).toEqual(expect.arrayContaining(['id', 'createdAt']));
    expect(offering(WRITES, 'entityType')).toEqual([]);
  });

  it("the pack's relations", () => {
    expect(without(KINDS, ['mentions', 'follows'])).toEqual([]);
  });

  it('the options of a walk and a link, a weight only for a relation that carries one', () => {
    expect(offered.get('walkOption')).toEqual(['depth']);
    expect(offered.get('linkDirection')!.sort()).toEqual(['both', 'in', 'out']);
    expect(offered.get('weightedLinkOption')).toEqual(expect.arrayContaining(['info', 'weight']));
    expect(offered.get('linkOption')).toContain('info');
    expect(offered.get('linkOption')).not.toContain('weight');
  });

  it('the features, and what the one that is named takes', () => {
    expect(offered.get('system')).toEqual(expect.arrayContaining(['notes', 'host/bus']));
    expect(offered.get('event')!.sort()).toEqual(['NOTE.CLOSE', 'NOTE.OPEN']);
    expect(offered.get('surfaceEvent')!.sort()).toEqual(['NOTE.RENAMED', 'SHOW', 'TAB.OPEN']);
    expect(offered.get('ask')!.sort()).toEqual(['count', 'export', 'rename']);
    expect(offered.get('askArgument')!.sort()).toEqual(['id', 'title']);
  });

  it('the parts of a feature, and the names that one part takes from another', () => {
    expect(offered.get('featurePart')).toEqual(expect.arrayContaining(['entities', 'settings', 'views', 'commands', 'surface']));
    expect(offered.get('settingsLayout')!.sort()).toEqual(['size', 'tone']);
    expect(offered.get('groupLayout')!.sort()).toEqual(['size', 'tone']);
    expect(offered.get('opens')).toEqual(['Card']);
    expect(offered.get('icon')).toEqual(expect.arrayContaining(['File', 'Sparkles']));
  });
});

it.each([
  ['a field', '"titel"', '"title"'],
  ['a written field', "'pinnd'", "'pinned'"],
  ['a relation', '"mentons"', '"mentions"'],
  ['the field an entry of the palette asks after', '"opn"', '"open"'],
  ['the field inside that', '"filter.tga"', '"filter.tag"'],
  ['the event an entry of the palette sends', '"TAB.OPNE"', '"TAB.OPEN"'],
  ['the event it sends once its keys are let go of', '"TAB.SHUT"', '"TAB.OPEN"'],
])('says of %s that is misspelled what it could have been', (_what, typo, right) => {
  expect(problems.filter((problem) => problem.includes(typo))).toEqual([expect.stringContaining(right)]);
});

it('has nothing to say of an entry of the palette whose machine knows all it names', () => {
  expect(entryProblems).toHaveLength(4);
});
