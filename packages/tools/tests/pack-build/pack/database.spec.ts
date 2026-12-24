// The app opens one database for all its packs, so what that wouldn't take of one is heard while the pack is built.
import { defineFeature, definePack, entity, id, relation, text, type Entity } from '@apackdev/sdk/define';
import { describePack } from '@apackdev/sdk/framework';
import type { RankDeclaration } from '@elmdb/ears';
import { expect, it } from 'vitest';
import { databaseProblems } from '../../../src/pack-build/pack/database.ts';

function problemsOf(entities: Record<string, Entity>, ranks?: Record<string, RankDeclaration>): string[] {
  const notes = defineFeature({ description: 'Notes', entities, relations: { cites: relation() }, ranks });
  return databaseProblems(describePack(definePack({ id: 'mine', name: 'Mine', features: { notes } }), { version: '1.0.0' }));
}

it('says each thing the database does not take, and where the pack declares it', () => {
  const Note = entity({ title: text(), Body_text: text() }, { search: { title: 0 }, shortCode: 'NTE' });
  const Notice = entity({ title: text() }, { shortCode: 'NTE' });
  expect(problemsOf({ Note, Notice }, { central: { types: ['Note', 'Nobody'], relations: ['cites'] } })).toEqual([
    "The database doesn't take types.Note.fields.Body_text: a field's name is lowerCamelCase, which \"Body_text\" isn't",
    "The database doesn't take types.Note.indexes.search.fields.title.weight: must be a positive number",
    'The database doesn\'t take types.Notice.shortCode.prefix: "NTE" is already Note\'s short code prefix',
    'The database doesn\'t take ranks.central.types[1]: no such type "Nobody"',
  ]);
});

it('says the one thing that comes without a list', () => {
  const Note = entity({ search: text(), title: text() }, { indexed: ['search'], search: ['title'] });
  expect(problemsOf({ Note })).toEqual([
    'The database doesn\'t take Note: a field named "search" is indexed, and the text index has that name',
  ]);
});

it("takes a field that names another pack's type, which the database holds as any id", () => {
  const Note = entity({ title: text(), about: id('Thread') }, { indexed: ['title'], search: ['title'], shortCode: 'NTE' });
  expect(problemsOf({ Note }, { central: { types: ['Note'], relations: ['cites'] } })).toEqual([]);
});
