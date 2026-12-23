// What a field says once, read three ways: what the database holds it to, what a settings page draws it from, and what it
// starts as.
import { describe, expect, it } from 'vitest';
import {
  bool,
  choice,
  entity,
  id,
  json,
  list,
  nullable,
  number,
  object,
  optional,
  record,
  relation,
  text,
} from '../../src/define/index.ts';
import { defaultsOf, missingDefaults, objectSchema } from '../../src/define/fields.ts';

describe('the fields of settings', () => {
  it('describe each kind of value, with what its page needs to draw it', () => {
    const fields = {
      name: text({ default: '', label: 'Name', help: 'Shown to others', placeholder: 'Ada' }),
      notes: text({ default: '', multiline: true }),
      folder: nullable(text({ control: 'directory' }), { default: null }),
      limit: number({ default: 5, min: 1, max: 60, step: 1, unit: 'minutes', control: 'slider' }),
      loud: bool({ default: false }),
      sort: choice({ options: { created: 'Newest first', visited: 'Last opened' }, default: 'created', control: 'segmented' }),
      size: nullable(choice({ options: ['s', 'l'] }), { default: null }),
      tags: list(text({ pattern: '^[a-z.*]+$', suggestions: ['debug.*'] }), { default: ['a'], min: 1, max: 9, control: 'tags' }),
      paths: record(text(), { default: {} }),
      opened: text({ default: '', readOnly: true }),
    };
    expect(objectSchema(fields)).toEqual({
      type: 'object',
      required: ['name', 'notes', 'folder', 'limit', 'loud', 'sort', 'size', 'tags', 'paths', 'opened'],
      additionalProperties: false,
      properties: {
        name: { type: 'string', title: 'Name', description: 'Shown to others', 'x-placeholder': 'Ada' },
        notes: { type: 'string', 'x-control': 'textarea' },
        folder: { type: ['string', 'null'], 'x-control': 'directory' },
        limit: { type: 'number', minimum: 1, maximum: 60, multipleOf: 1, 'x-unit': 'minutes', 'x-control': 'slider' },
        loud: { type: 'boolean' },
        sort: {
          type: 'string',
          enum: ['created', 'visited'],
          'x-labels': { created: 'Newest first', visited: 'Last opened' },
          'x-control': 'segmented',
        },
        size: { type: ['string', 'null'], enum: ['s', 'l', null] },
        tags: {
          type: 'array',
          items: { type: 'string', pattern: '^[a-z.*]+$', examples: ['debug.*'] },
          minItems: 1,
          maxItems: 9,
          'x-control': 'tags',
        },
        paths: { type: 'object', additionalProperties: { type: 'string' } },
        opened: { type: 'string', readOnly: true },
      },
    });
  });

  it('keep a label where a page looks for it, also of a field that may be null', () => {
    const shortcut = object({ key: text(), global: optional(bool()) }, { label: 'Shortcut', control: 'shortcut' });
    expect(nullable(shortcut).schema).toEqual({
      title: 'Shortcut',
      anyOf: [
        {
          type: 'object',
          required: ['key'],
          properties: { key: { type: 'string' }, global: { type: 'boolean' } },
          additionalProperties: false,
          'x-control': 'shortcut',
        },
        { type: 'null' },
      ],
    });
  });

  it('start an object as what is in it starts as, once all of it does', () => {
    const chat = object({ quick: bool({ default: true }), folder: optional(text()) });
    expect(chat).toMatchObject({ defaulted: true, default: { quick: true } });
    expect(object({ quick: bool({ default: true }), name: text() }).defaulted).toBe(false);
    expect(missingDefaults({ chat, name: text(), folder: optional(text()) })).toEqual(['name']);
  });

  it('give each their own copy of what they start as', () => {
    const fields = { tags: list(text(), { default: ['a'] }) };
    (defaultsOf(fields).tags as string[]).push('b');
    expect(defaultsOf(fields)).toEqual({ tags: ['a'] });
  });
});

describe('an entity', () => {
  it('holds its rows to what its fields say, and finds them as its options do', () => {
    const { rules } = entity(
      {
        topic: text(),
        status: choice({ options: ['open', 'done'] }),
        pinned: optional(bool()),
        icon: nullable(text(), { default: null }),
        parent: optional(id('Thread', 'Note')),
        tags: list(text()),
        sizes: list(nullable(number())),
        meta: json<{ model: string }>(),
        chat: object({ quick: bool() }),
      },
      { indexed: ['pinned'], search: ['topic'], stem: 'en', substrings: ['topic'], changeOrder: true, shortCode: 'THR' },
    );
    expect(rules).toEqual({
      required: ['chat', 'icon', 'meta', 'sizes', 'status', 'tags', 'topic'],
      shortCode: 'THR',
      indexes: ['pinned'],
      search: { fields: { topic: 1 }, stem: 'en' },
      substrings: ['topic'],
      changeOrder: true,
      fields: {
        topic: { type: 'string' },
        status: { type: 'enum', values: ['done', 'open'] },
        pinned: { type: 'boolean', optional: true },
        icon: { type: 'string', nullable: true },
        parent: { type: 'ref', to: ['Note', 'Thread'], optional: true },
        tags: { type: 'list', of: { type: 'string' } },
        // What the engine can't say of a list's elements, it doesn't check
        sizes: { type: 'list', of: { type: 'any' } },
        meta: { type: 'any' },
        chat: { type: 'any' },
      },
    });
  });

  it('weighs what it searches as it is told to', () => {
    expect(entity({ title: text(), content: text() }, { search: { title: 3, content: 1 } }).rules.search).toEqual({
      fields: { title: 3, content: 1 },
    });
  });

  it('is linked by relations that say only what holds of them', () => {
    expect(relation()).toEqual({ weighted: false });
    expect(relation({ acyclic: true, key: ['role'], weighted: true })).toEqual({ acyclic: true, key: ['role'], weighted: true });
  });
});
