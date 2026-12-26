// The app opens one database for all its packs, so what that wouldn't take of one is heard while the pack is built.
import { defineFeature, definePack, entity, id, number, relation, text, type Entity } from '@apackdev/sdk/define';
import { describePack } from '@apackdev/sdk/framework';
import { expect, it } from 'vitest';
import { databaseProblems } from '../../../src/pack-build/pack/database.ts';

function problemsOf(entities: Record<string, Entity>): string[] {
  const notes = defineFeature({ description: 'Notes', entities, relations: { cites: relation() } });
  return databaseProblems(describePack(definePack({ id: 'mine', name: 'Mine', features: { notes } }), { version: '1.0.0' }));
}

it('says each thing the database does not take, and where the pack declares it', () => {
  const Note = entity({ title: text(), pages: number() }, { search: { title: 0 }, substrings: ['pages'] });
  const Side_note = entity({ title: text() }, { search: { title: 0 } });
  expect(problemsOf({ Note, Side_note })).toEqual([
    "The database doesn't take types.Note.indexes.text:search: text index field 'title' weight must be >= 1",
    "The database doesn't take types.Note.indexes.text:substrings: trigram index field 'pages' does not support trigram indexing (got Number)",
    "The database doesn't take types.Side_note.indexes.text:search: text index field 'title' weight must be >= 1",
  ]);
});

it('says the one thing that the data refuses before the database is asked', () => {
  const Note = entity({ title: text(), createdAt: number() });
  expect(problemsOf({ Note })).toEqual([
    'The database doesn\'t take The entity Note has a field "createdAt": every row has that already, and the data writes it',
  ]);
});

it("takes a field that names another pack's type, which the database holds as any id", () => {
  const Note = entity({ title: text(), about: id('Thread') }, { indexed: ['title', 'about'], search: ['title'], shortCode: 'NTE' });
  expect(problemsOf({ Note })).toEqual([]);
});
