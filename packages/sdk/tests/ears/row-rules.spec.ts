// What a pack declares of its rows, as the database's schema: a declaration that it can't hold is refused by the names of
// the entity and the field, never by something the database says of its own.
import { expect, it } from 'vitest';
import { _engineSchema, type RowRules } from '../../src/ears/row-rules.ts';
import { _openTestDatabase } from '../../src/testing/index.ts';

const schemaOf = (rules: RowRules) => _engineSchema({ entities: { Note: rules }, relations: {} }).types!.Note!;
const text = { type: 'string' } as const;
/** As the database holds a field of a pack's, whatever the pack says of it: a stored row may be older than what it says */
const held = { optional: true, nullable: true };

it('gives every entity its times and what content is found by, and hides nothing of what it holds', () => {
  expect(schemaOf({ fields: { title: text } })).toEqual({
    fields: {
      createdAt: { type: 'number' },
      updatedAt: { type: 'number', optional: true },
      trashedAt: { type: 'number', optional: true },
      contentKey: { type: 'string', optional: true },
      contentHash: { type: 'string', optional: true },
      title: { ...text, ...held },
    },
    indexes: { contentKey: { kind: 'value', fields: ['contentKey'] } },
  });
});

it('keeps an id as text, so that one of a row that is gone, or of a pack that is, is held still', () => {
  const { fields } = schemaOf({
    fields: {
      page: { type: 'ref', to: ['Page'], optional: true },
      pages: { type: 'list', of: { type: 'ref', to: [] } },
      when: { type: 'number', nullable: true },
    },
  });
  expect(fields).toMatchObject({
    page: { type: 'string', ...held },
    pages: { type: 'list', of: { type: 'string' }, ...held },
    when: { type: 'number', ...held },
  });
});

it('finds rows by values, by several at once, in a list and by their words', () => {
  const { indexes } = schemaOf({
    fields: { state: text, at: { type: 'number' }, tags: { type: 'list', of: text }, body: text },
    shortCode: 'NTE',
    indexes: ['state', ['state', 'at'], 'tags', 'createdAt'],
    search: { body: 1, state: 3 },
    substrings: ['body'],
    embed: { from: ['body'], model: 'openai:text-embedding-3-small', dims: 3 },
  });
  expect(indexes).toEqual({
    contentKey: { kind: 'value', fields: ['contentKey'] },
    state: { kind: 'value', fields: ['state'] },
    'state+at': { kind: 'value', fields: ['state', 'at'] },
    tags: { kind: 'trigram', fields: ['tags'] },
    createdAt: { kind: 'value', fields: ['createdAt'] },
    shortCode: { kind: 'value', fields: ['shortCode'], unique: true },
    'text:search': {
      kind: 'text',
      fields: [
        ['body', 1],
        ['state', 3],
      ],
    },
    'text:substrings': { kind: 'trigram', fields: ['body'] },
    'vector:openai:text-embedding-3-small': { kind: 'vector', fields: ['body'], dims: 3 },
    embeddedBy: { kind: 'value', fields: ['embeddedBy'] },
  });
});

it.each<[string, RowRules]>([
  ['The entity Note has a field "createdAt": every row has that already', { fields: { createdAt: { type: 'number' } } }],
  ['The entity Note has a field "id"', { fields: { id: text } }],
  ['The entity Note is found by "titel", a field it doesn\'t have', { fields: { title: text }, indexes: ['titel'] }],
  ['The entity Note is found by "titel"', { fields: { title: text }, search: { titel: 1 } }],
  [
    "The entity Note can't be indexed by title and tags",
    { fields: { title: text, tags: { type: 'list', of: text } }, indexes: [['title', 'tags']] },
  ],
  ["The entity Note can't be indexed by sizes", { fields: { sizes: { type: 'list', of: { type: 'number' } } }, indexes: ['sizes'] }],
])('refuses: %s', (said, rules) => {
  expect(() => schemaOf(rules)).toThrow(said);
});

it('is a schema that the database takes, for an entity that declares its fields and for one that does not', () => {
  const { ears } = _openTestDatabase({
    entityTypes: ['Note', 'Loose'],
    relationKinds: ['has'],
    relationRules: { has: { acyclic: true, weighted: true } },
    rowRules: {
      Note: {
        fields: { state: text, tags: { type: 'list', of: text, optional: true } },
        shortCode: 'NTE',
        indexes: [['state', 'createdAt'], 'tags'],
        search: { state: 1 },
        substrings: ['state'],
        embed: { from: ['state'], model: 'openai:text-embedding-3-small', dims: 3 },
      },
      Loose: { indexes: ['key'] },
    },
  });
  ears.create('Note', { state: 'open' });
  const id = ears.create('Loose', { key: 'a', more: 1 });
  expect(ears.query.of('Loose').where('key', 'a').all()).toMatchObject([{ id, key: 'a', more: 1 }]);
});
