// What an editor offers where a pack names its data and its features. A type can take and refuse all the right things
// and offer nothing (`packages/apack-sdk/TYPED-EARS.md`, Incidents), which no type check sees, so each position is asked
// of the language service. The doors are those of the SDK's `mini`, which are as a build writes them.
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';

const SDK = path.join(import.meta.dirname, '../../../apack-sdk');

/** `|name|` marks a position, and what is offered there goes by that name below */
const SOURCE = `
import { create, getAttr, newId, query, update, write } from './__generated__/ears.ts';
import { ask, broadcast, tell } from './__generated__/events.ts';
import type { IdOf } from '../../../../src/define/index.ts';
declare const note: IdOf<'Note'>;

query('|query|');
query.all().ofType('|ofType|');
newId('|newId|');
create('|created|', { title: 'x' });
query.ids(note).out('mentions', '|out|');
query.ids(note).in('mentions', '|in|');
query.ids(note).both('mentions', '|both|');
query.ids(note).ancestors('mentions', '|ancestors|');
query.ids(note).descendants('mentions', '|descendants|');

query('Note').pick(['|pick|']);
query('Note').pickOne(['|pickOne|']);
query.ids(note).out('mentions', 'Note').pick(['|outPick|']);
query('Note').where('|where|');
query('Note').has('|has|');
query('Note').lacks('|lacks|');
query('Note').orderBy('|orderBy|');
query('Note').distinct('|distinct|');
query('Note').groupBy('|groupBy|');
query('Note').search('x', { fields: ['|searchFields|'] });
query('Note').search('x', { recency: { field: '|recencyField|', halfLife: 1 } });
query('Note').search('x').hits({ fields: ['|hitsFields|'] });
query('Note').hybrid('x', [1], { fields: ['|hybridFields|'] });
getAttr(note, '|getAttr|');
query.ids(note).pickOne()!.|row|title;
query('Note').pickAll()[0]!.|rows|title;

write(note).set('|set|', true);
write(note).append('|append|', true);
write(note).removeAt('|removeAt|', 0);
write(note).delete('|delete|');
create('Note', { |create| });
update(note, { |update| });

query.ids(note).out('|outKind|');
query.ids(note).both('|bothKind|');
query.ids(note).ancestors('|ancestorsKind|');
query.ids(note).descendants('|descendantsKind|');
query.ids(note).pathTo(note, '|pathToKind|');
query.ids(note).degrees('|degreesKind|');
query('Note').linkedTo('|linkedToKind|', note);
query('Note').rank('|rankKind|');
query('Note').weakComponents('|weakComponentsKind|');
query('Note').strongComponents('|strongComponentsKind|');
query('Note').communities('|communitiesKind|');
query('Note').topological('|topologicalKind|');
query('Note').similar(note, '|similarKind|');
write(note).link('|linkKind|', note);

query('Note').similar(note, 'mentions', { measure: '|similarMeasure|' });
query('Note').topological('mentions', { direction: '|topologicalDirection|' });
query('Note').rank('mentions', { |rankOption| });
query('Note').ranked('|rankIndex|');
write(note).link('follows', note, { |weightedLinkOption| });
write(note).link('mentions', note, { |linkOption| });
query.all().withRole('|withRole|');
write(note).grant('|grantRole|');

tell('|system|', { type: 'NOTE.CLOSE' });
tell('notes', { type: '|event|' });
broadcast('notes', { type: '|surfaceEvent|' });
void ask('notes', '|ask|');
void ask('notes', 'rename', { |askArgument| });

query('Note').has('titel');
write(note).set('pinnd', true);
write(note).link('mentons', note);
write(note).grant('dialy');
`;

const NAMES = ['query', 'ofType', 'newId', 'created', 'out', 'in', 'both', 'ancestors', 'descendants'];
const READS = [
  'pick',
  'pickOne',
  'outPick',
  'where',
  'has',
  'lacks',
  'orderBy',
  'distinct',
  'groupBy',
  'searchFields',
  'recencyField',
  'hitsFields',
  'hybridFields',
  'getAttr',
  'row',
  'rows',
];
const WRITES = ['set', 'append', 'removeAt', 'create', 'update'];
const KINDS = [
  'outKind',
  'bothKind',
  'ancestorsKind',
  'descendantsKind',
  'pathToKind',
  'degreesKind',
  'linkedToKind',
  'rankKind',
  'weakComponentsKind',
  'strongComponentsKind',
  'communitiesKind',
  'topologicalKind',
  'similarKind',
  'linkKind',
];
const ROLES = ['withRole', 'grantRole'];

const offered = new Map<string, string[]>();
let problems: string[];

beforeAll(() => {
  const file = path.join(SDK, 'tests/generated/mini/src/completions.ts');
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
  const read = (name: string) => (name === file ? text : fs.existsSync(name) ? fs.readFileSync(name, 'utf8') : undefined);
  const service = ts.createLanguageService({
    ...ts.sys,
    useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
    getCurrentDirectory: () => SDK,
    getCompilationSettings: () => options,
    getDefaultLibFileName: ts.getDefaultLibFilePath,
    getScriptFileNames: () => [file],
    getScriptVersion: () => '1',
    getScriptSnapshot: (name) => {
      const source = read(name);
      return source === undefined ? undefined : ts.ScriptSnapshot.fromString(source);
    },
    fileExists: (name) => name === file || fs.existsSync(name),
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
  problems = service.getSemanticDiagnostics(file).map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, ' '));
});

/** The positions of `at` that don't offer every one of `names` */
const without = (at: readonly string[], names: readonly string[]) =>
  at.filter((position) => !names.every((name) => offered.get(position)!.includes(name)));
/** The positions of `at` that offer `name` */
const offering = (at: readonly string[], name: string) => at.filter((position) => offered.get(position)!.includes(name));

describe('an editor offers', () => {
  it("the entities a pack may name: its own and the SDK's", () => {
    expect(without(NAMES, ['Memo', 'Note', 'Flow', 'Document'])).toEqual([]);
    expect(offering(NAMES, 'Relation'), 'a relation is no entity').toEqual([]);
  });

  it("an entity's fields where one is read, and those a pack may write where one is written", () => {
    expect(without(READS, ['title', 'pinned', 'createdAt'])).toEqual([]);
    expect(without(WRITES, ['title', 'pinned'])).toEqual([]);
    expect(offering(['set', 'append', 'removeAt', 'update'], 'createdAt'), 'the engine writes these').toEqual([]);
    expect(offered.get('create')).toEqual(expect.arrayContaining(['id', 'createdAt']));
    expect(offering(WRITES, 'entityType')).toEqual([]);
    expect(offered.get('delete'), 'only a field that may be absent').toEqual(expect.arrayContaining(['pinned', 'parent']));
    expect(offered.get('delete')).not.toContain('title');
  });

  it("the relations, roles and ranks of the pack and the SDK's", () => {
    expect(without(KINDS, ['mentions', 'follows', 'contains'])).toEqual([]);
    expect(without(ROLES, ['daily', 'root_flow'])).toEqual([]);
    expect(offered.get('rankIndex')).toEqual(['linked']);
  });

  it('the options of a walk and a link, a weight only for a relation that carries one', () => {
    expect(offered.get('similarMeasure')!.sort()).toEqual(['adamicAdar', 'jaccard']);
    expect(offered.get('topologicalDirection')!.sort()).toEqual(['in', 'out']);
    expect(offered.get('rankOption')).toEqual(expect.arrayContaining(['direction', 'seeds', 'weights']));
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
});

it.each([
  ['a field', '"titel"', '"title"'],
  ['a written field', '"pinnd"', '"pinned"'],
  ['a relation', '"mentons"', '"mentions"'],
  ['a role', '"dialy"', '"daily"'],
])('says of %s that is misspelled what it could have been', (_what, typo, right) => {
  expect(problems.filter((problem) => problem.includes(typo))).toEqual([expect.stringContaining(right)]);
});
