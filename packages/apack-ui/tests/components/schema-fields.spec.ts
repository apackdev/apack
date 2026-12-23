// A schema read as a form: what each property is asked for with, in which parts, and what is wrong with what is written
import { describe, expect, it } from 'vitest';
import {
  problemsWith,
  readForm,
  searchForm,
  shownFor,
  startOf,
  valueFor,
  withValue,
  type FormLayout,
  type FormPart,
  type JsonSchema,
  type RowsField,
  type SchemaField,
} from '../../src/components/internal/schema-fields.ts';

const object = (properties: Record<string, JsonSchema>, more: JsonSchema = {}): JsonSchema => ({ type: 'object', properties, ...more });

/** The field of one property, which is needed unless the schema says otherwise */
function fieldOf(property: JsonSchema, { isRequired = true, defaults }: { isRequired?: boolean; defaults?: unknown } = {}): SchemaField {
  const [part] = readForm(object({ it: property }, isRequired ? { required: ['it'] } : {}), undefined, defaults);
  const [row] = part.rows;
  if (!('field' in row)) throw new Error('This is a group of fields');
  return row.field;
}

/** The parts of a form in a form short enough to compare: each with its title and the names of its fields, or its component */
const outline = (parts: readonly FormPart[]) =>
  parts.map((part) => [
    part.title,
    part.component ?? part.rows.map((row) => `${'  '.repeat(row.depth)}${'heading' in row ? `${row.heading}:` : row.field.name}`),
  ]);

const wrongWith = (field: SchemaField, shown: unknown) => problemsWith(field, shown).map(({ message }) => message);

describe('what a property is asked for with', () => {
  it.each<[string, JsonSchema, Partial<SchemaField> & Record<string, unknown>]>([
    ['a yes or no', { type: 'boolean' }, { kind: 'switch' }],
    ['a text', { type: 'string', 'x-placeholder': 'main' }, { kind: 'text', placeholder: 'main' }],
    ['a long text', { type: 'string', 'x-control': 'textarea' }, { kind: 'long-text' }],
    ['a color', { type: 'string', 'x-control': 'color' }, { kind: 'color' }],
    ['a folder', { type: 'string', 'x-control': 'directory' }, { kind: 'directory' }],
    ['a number', { type: 'number', minimum: 60, 'x-unit': 'seconds' }, { kind: 'number', min: 60, unit: 'seconds', isSlider: false }],
    ['a whole number', { type: 'integer' }, { kind: 'number', step: 1 }],
    ['a number between two', { type: 'number', minimum: 0, maximum: 9, 'x-control': 'slider' }, { kind: 'number', isSlider: true }],
    ['keys', { type: 'object', 'x-control': 'shortcut' }, { kind: 'shortcut', isText: false }],
    ['keys in a text', { type: 'string', 'x-control': 'shortcut' }, { kind: 'shortcut', isText: true }],
    [
      'names',
      { type: 'array', items: { type: 'string', examples: ['debug.*'] } },
      { kind: 'names', offered: ['debug.*'], takesOthers: true },
    ],
    [
      'some of a few names',
      { type: 'array', items: { type: 'string', enum: ['a', 'b'] } },
      { kind: 'names', offered: ['a', 'b'], takesOthers: false },
    ],
    ['names to take away', { type: 'array', items: { type: 'string', readOnly: true } }, { kind: 'names-to-remove' }],
    ['values under names', { type: 'object', additionalProperties: { type: 'string' } }, { kind: 'record' }],
  ])('%s', (_what, schema, field) => {
    expect(fieldOf(schema)).toMatchObject(field);
  });

  it('chooses among what there is, called what the schema calls it', () => {
    const schema = {
      type: 'string',
      'enum': ['osc8', 'all-links', 'off'],
      'x-labels': { osc8: 'Declared links only' },
      'x-control': 'segmented',
    };
    expect(fieldOf(schema)).toMatchObject({
      kind: 'choice',
      isSegmented: true,
      choices: [
        { value: 'osc8', label: 'Declared links only' },
        { value: 'all-links', label: 'All links' },
        { value: 'off', label: 'Off' },
      ],
    });
  });

  it('says a choice nobody named in words, and one that is no name as it is written', () => {
    const { choices } = fieldOf({ enum: ['replaceOnCollision', 'GET', 'gpt-5', 12] }) as { choices: { label: string }[] };
    expect(choices.map(({ label }) => label)).toEqual(['Replace on collision', 'GET', 'gpt-5', '12']);
  });

  it.each<[string, JsonSchema]>([
    ['a slider with no end', { type: 'number', minimum: 0, 'x-control': 'slider' }],
    ['one that may be left out', { type: ['number', 'null'], minimum: 0, maximum: 9, 'x-control': 'slider' }],
  ])('writes a number where a slider has no place for it: %s', (_what, schema) => {
    expect(fieldOf(schema)).toMatchObject({ kind: 'number', isSlider: false });
  });

  it.each<[string, JsonSchema]>([
    ['anything', {}],
    ['an object nobody described', { type: 'object' }],
    ['one of two types', { type: ['string', 'number'] }],
    ['a list of lists', { type: 'array', items: { type: 'array' } }],
    ['a list of objects with lists in them', { type: 'array', items: object({ names: { type: 'array', items: { type: 'string' } } }) }],
    ['a list that may be none', { type: ['array', 'null'], items: { type: 'string' } }],
    ['objects under names', { type: 'object', additionalProperties: object({ program: { type: 'string' } }) }],
  ])('asks for %s as JSON, rather than leaving it out', (_what, schema) => {
    expect(fieldOf(schema).kind).toBe('json');
  });

  it('calls a property by its title, and one without by its name', () => {
    expect(fieldOf({ type: 'boolean', title: 'Copy a selection', description: 'As you let go' })).toMatchObject({
      label: 'Copy a selection',
      help: 'As you let go',
    });
    const [part] = readForm(object({ copyOnSelect: { type: 'boolean' }, 'claude-code_path': { type: 'string' } }));
    expect(part.rows.map((row) => ('field' in row ? row.field.label : ''))).toEqual(['Copy on select', 'Claude code path']);
  });

  it.each<[string, JsonSchema]>([
    ['a list of types', { type: ['string', 'null'] }],
    ['two alternatives', { anyOf: [{ type: 'string' }, { type: 'null' }] }],
  ])('may be none by %s, which an empty text then is', (_how, schema) => {
    const field = fieldOf(schema);
    expect(field).toMatchObject({ kind: 'text', none: 'null' });
    expect(wrongWith(field, '')).toEqual([]);
    expect(valueFor(field, '')).toBeNull();
  });

  it('offers none as a choice of its own', () => {
    const schema = { type: ['string', 'null'], 'enum': ['dark', null], 'x-labels': { null: 'As the system has it' } };
    expect(fieldOf(schema)).toMatchObject({
      choices: [
        { value: null, label: 'As the system has it' },
        { value: 'dark', label: 'Dark' },
      ],
    });
    expect(fieldOf({ type: ['boolean', 'null'] })).toMatchObject({
      kind: 'choice',
      choices: [
        { value: null, label: 'Not set' },
        { value: true, label: 'On' },
        { value: false, label: 'Off' },
      ],
    });
  });

  it.each<[string, JsonSchema]>([
    ['one of a few', { type: 'string', enum: ['low', 'high'] }],
    ['on, off or neither', { type: ['boolean', 'null'] }],
    ['one of a few that are named', { 'type': 'string', 'enum': ['low', 'high'], 'x-labels': { low: 'A little' } }],
  ])('calls none of %s what an empty one is said to show', (_what, schema) => {
    const field = fieldOf({ ...schema, 'x-placeholder': 'Its own choice' }, { isRequired: false });
    expect(field).toHaveProperty('choices.0', { value: null, label: 'Its own choice' });
  });

  it('takes away one that is neither required nor given a default when it is emptied', () => {
    const optional = fieldOf({ type: 'string' }, { isRequired: false });
    expect(optional.none).toBe('absent');
    expect(valueFor(optional, '')).toBeUndefined();
    // With a default, being without one is being the default again, which is not what an empty text says
    expect(fieldOf({ type: 'string', default: 'main' }, { isRequired: false }).none).toBeUndefined();
    expect(fieldOf({ type: 'string' }, { isRequired: false, defaults: { it: '' } }).none).toBeUndefined();
  });

  it('reads what a schema names, with its own words over that', () => {
    const schema: JsonSchema = object(
      { phone: { $ref: '#/definitions/Phone', title: 'Work phone' } },
      { definitions: { Phone: { type: 'string', title: 'Phone', description: 'With its country' } } },
    );
    const [part] = readForm(schema);
    expect(part.rows[0]).toMatchObject({ field: { kind: 'text', label: 'Work phone', help: 'With its country' } });
  });

  it('ends where a schema holds itself', () => {
    const folder = object({ name: { type: 'string' }, inside: { $ref: '#/definitions/Folder' } });
    const schema = object({ folder: { $ref: '#/definitions/Folder' } }, { definitions: { Folder: folder } });
    expect(outline(readForm(schema))).toEqual([['Folder', ['name', 'inside']]]);
  });
});

describe('the parts of a form', () => {
  const schema = object({
    preview: { type: 'boolean' },
    fetch: { type: 'boolean' },
    lastFolder: { type: 'string', readOnly: true },
    keys: object(
      { open: { type: 'object', 'x-control': 'shortcut' }, close: { type: 'object', 'x-control': 'shortcut' } },
      { title: 'Shortcuts' },
    ),
    spare: { type: 'boolean' },
  });
  const drawn = (layout?: FormLayout) => outline(readForm(schema, layout));

  it('are one for the fields and one for each object, without a layout', () => {
    expect(drawn()).toEqual([
      [undefined, ['preview', 'fetch']],
      ['Shortcuts', ['open', 'close']],
      [undefined, ['spare']],
    ]);
  });

  it('are in the order of the layout, with whatever it forgets behind', () => {
    expect(
      drawn([
        { title: 'Git', fields: ['fetch'] },
        { title: 'Account', component: './account.vue' },
        { title: 'Everything else', fields: ['keys', 'preview'] },
      ]),
    ).toEqual([
      ['Git', ['fetch']],
      ['Account', './account.vue'],
      ['Everything else', ['Shortcuts:', '  open', '  close', 'preview']],
      [undefined, ['spare']],
    ]);
  });

  it('leave to a component the settings it says are in it', () => {
    expect(drawn([{ title: 'Keys', component: './keys.vue', fields: ['keys', 'fetch'] }])).toEqual([
      ['Keys', './keys.vue'],
      [undefined, ['preview', 'spare']],
    ]);
  });

  it('draws nothing of what the feature keeps by itself', () => {
    expect(JSON.stringify(drawn([{ fields: ['lastFolder', 'preview'] }]))).not.toContain('lastFolder');
  });

  it('takes the title of a layout over the object’s own', () => {
    expect(drawn([{ title: 'Keyboard', fields: ['keys'] }])[0]).toEqual(['Keyboard', ['open', 'close']]);
  });
});

describe('a search', () => {
  const schema = object({
    fetch: { type: 'boolean', title: 'Fetch by itself', description: 'Asks the remote for new commits' },
    cursor: { type: 'string', enum: ['bar', 'block'], title: 'Cursor' },
    keys: object({ open: { type: 'boolean', title: 'Open it' }, close: { type: 'boolean', title: 'Close it' } }, { title: 'Shortcuts' }),
  });
  const parts = readForm(schema, [
    { title: 'Git', fields: ['fetch', 'keys'] },
    { title: 'Terminal', component: './terminal.vue', fields: ['cursor'] },
  ]);
  const found = (query: string) => outline(searchForm(parts, query));

  it.each([
    ['a name', 'fetch', [['Git', ['fetch']]]],
    ['the help, whatever the capitals', 'REMOTE', [['Git', ['fetch']]]],
    ['one of the choices, of a setting that a component draws', 'block', [['Terminal', './terminal.vue']]],
    ['every word somewhere, its part’s title included', 'commits git', [['Git', ['fetch']]]],
    ['nothing with only some of the words', 'cursor remote', []],
  ])('finds %s', (_what, query, result) => {
    expect(found(query)).toEqual(result);
  });

  it('keeps the name of the object above what it finds', () => {
    expect(found('close')).toEqual([['Git', ['Shortcuts:', '  close']]]);
  });

  it('shows all of a part that is found by its own name', () => {
    expect(found('git')).toEqual([['Git', ['fetch', 'Shortcuts:', '  open', '  close']]]);
  });
});

it('starts as its defaults, with something to show for each field that is needed', () => {
  const schema = object(
    {
      model: { type: 'string', default: 'opus' },
      effort: { type: 'string' },
      isFast: { type: 'boolean' },
      files: { type: 'array', items: { type: 'string' } },
      count: { type: 'number' },
      limits: object({ turns: { type: 'number', default: 3 } }),
    },
    { required: ['isFast', 'files', 'count'] },
  );
  expect(startOf(schema)).toEqual({ model: 'opus', isFast: false, files: [], limits: { turns: 3 } });
});

describe('a value in what a form holds', () => {
  it('is set beside the others, in objects that weren’t there', () => {
    const held = { keys: { open: 1 } };
    expect(withValue(held, ['keys', 'close'], 2)).toEqual({ keys: { open: 1, close: 2 } });
    expect(withValue(undefined, ['keys', 'close'], 2)).toEqual({ keys: { close: 2 } });
    expect(held).toEqual({ keys: { open: 1 } });
  });

  it('is taken away by undefined', () => {
    expect(withValue({ a: 1, b: 2 }, ['a'], undefined)).toEqual({ b: 2 });
    expect('a' in withValue({ a: 1 }, ['a'], undefined)).toBe(false);
  });

  it.each<[string, JsonSchema, unknown]>([
    ['values under names', { type: 'object', additionalProperties: { type: 'number' } }, { one: 1, two: 2 }],
    ['JSON', {}, { a: [1, null] }],
    ['a list', { type: 'array', items: { type: 'string' } }, ['a']],
    ['keys', { type: 'object', 'x-control': 'shortcut' }, { modifiers: ['cmd'], key: 'p' }],
    ['keys in a text', { type: 'string', 'x-control': 'shortcut' }, 'cmd+shift+p'],
  ])('comes back from its control as it went in: %s', (_what, schema, value) => {
    const field = fieldOf(schema);
    expect(valueFor(field, shownFor(field, value))).toEqual(value);
  });

  it('shows no keys for those that are none', () => {
    expect(shownFor(fieldOf({ type: 'string', 'x-control': 'shortcut' }), 'hyper+q')).toBeUndefined();
    expect(shownFor(fieldOf({ type: ['string', 'null'], 'x-control': 'shortcut' }), 'hyper+q')).toBeNull();
  });
});

describe('what is wrong', () => {
  it.each<[string, JsonSchema, unknown, string[]]>([
    ['a text that is needed', { type: 'string' }, '', ['Write something here']],
    ['one of blanks', { type: 'string' }, '  ', ['Write something here']],
    ['a short one', { type: 'string', minLength: 3 }, 'ab', ['Write at least 3 characters']],
    ['one in another form', { type: 'string', pattern: '^[a-z]+$', 'x-placeholder': 'main' }, 'A 1', ['Write it like main']],
    ['a number that isn’t there', { type: 'number' }, undefined, ['Write a number']],
    ['a small one', { type: 'number', minimum: 60, 'x-unit': 'seconds' }, 5, ['At least 60 seconds']],
    ['a big one', { type: 'number', maximum: 10 }, 11, ['At most 10']],
    ['a part of a whole number', { type: 'integer' }, 1.5, ['Write a whole number']],
    ['a number between two steps', { type: 'number', multipleOf: 0.1 }, 0.25, ['In steps of 0.1']],
    ['the last of a list that has to have one', { type: 'array', items: { type: 'string' }, minItems: 1 }, [], ['Keep at least one']],
    [
      'a name in another form',
      { type: 'array', items: { type: 'string', pattern: '^\\w+$' } },
      ['ok', 'a b'],
      ['“a b”: It can’t be written like this'],
    ],
    ['what isn’t JSON', {}, '{ a: 1 }', ['This isn’t JSON']],
    ['a choice that isn’t there any more', { type: 'string', enum: ['a'] }, 'b', ['Choose one of these']],
  ])('%s', (_what, schema, shown, problems) => {
    expect(wrongWith(fieldOf(schema), shown)).toEqual(problems);
  });

  it.each<[string, JsonSchema, unknown]>([
    // 0.3 / 0.1 is 2.9999999999999996
    ['a number of tenths', { type: 'number', multipleOf: 0.1 }, 0.3],
    ['a text that is empty by default', { type: 'string', default: '' }, ''],
  ])('and nothing with %s', (_what, schema, shown) => {
    expect(wrongWith(fieldOf(schema), shown)).toEqual([]);
  });

  it('names the line and the cell of a list', () => {
    const lines = fieldOf({
      type: 'array',
      items: object({ label: { type: 'string' }, command: { type: 'string' } }, { required: ['label', 'command'] }),
    });
    expect(
      problemsWith(lines, [
        { label: 'Build', command: 'make' },
        { label: 'Test', command: '' },
      ]),
    ).toEqual([{ row: 1, cell: 'command', message: 'Write something here' }]);
  });

  it('takes no name twice', () => {
    const field = fieldOf({ type: 'object', additionalProperties: { type: 'string' } });
    expect(
      problemsWith(field, [
        { name: 'a', value: '1' },
        { name: 'a', value: '2' },
      ]),
    ).toEqual([{ row: 1, cell: 'name', message: 'This name is already there' }]);
  });
});

it('gives a line only the fields that are written, and makes the rest', () => {
  const lines = fieldOf({
    type: 'array',
    items: object({ id: { type: 'string', readOnly: true }, name: { type: 'string' } }, { required: ['id', 'name'] }),
  }) as RowsField;
  expect(lines.cells.map(({ name }) => name)).toEqual(['name']);
  expect(lines.made.map(({ name }) => name)).toEqual(['id']);
});
