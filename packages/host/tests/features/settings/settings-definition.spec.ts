// What the settings of a pack or a feature are checked with, made of what its manifest says of them
import { describe, expect, it } from 'vitest';
import { testPack } from '@apackdev/host/testing';
import { bool, choice, list, nullable, number, object, optional, record, text } from '@apackdev/sdk/define';
import type { PackManifest, SettingsDefinition } from '@apackdev/sdk/framework';
import { compileSettingsDefinition, settingsDefinitionProblems } from '../../../src/features/settings/compile.ts';

const { manifest } = testPack({
  id: 'memo-pack',
  features: {
    memos: {
      settings: {
        name: text({ default: '', label: 'Name', help: 'Shown to others', placeholder: 'Ada', multiline: true }),
        folder: nullable(text({ control: 'directory' }), { default: null }),
        limit: number({ default: 25, min: 0, max: 25, step: 1 }),
        volume: number({ default: 0.3, min: 0, max: 1, step: 0.1, unit: 'dB', control: 'slider' }),
        sort: choice({ options: { created: 'Newest first', visited: 'Last opened' }, default: 'created', control: 'segmented' }),
        size: nullable(choice({ options: ['s', 'l'] }), { default: null }),
        tags: list(text(), { default: [], control: 'tags' }),
        shortcut: nullable(object({ key: text(), global: optional(bool()) }), { default: null }),
        paths: record(text(), { default: {} }),
      },
      settingsLayout: [{ title: 'All', fields: ['name', 'folder'] }],
      settingsForm: './settings.vue',
    },
  },
});
const settings = manifest.features.memos!.settings!;

describe('what a feature says of its settings', () => {
  it('takes every kind of field, whatever each says to the settings page', () => {
    const changed = { folder: '/tmp', volume: 0.7, size: 'l', shortcut: { key: 'k' }, paths: { shell: '/bin/zsh' }, tags: ['new'] };
    expect(compileSettingsDefinition(settings).validate({ ...settings.defaults, ...changed })).toEqual([]);
  });

  it.each([
    { limit: -1 },
    { limit: 1.5 },
    { limit: '5' },
    { volume: 0.35 },
    { volume: 1.1 },
    { sort: 'other' },
    { sort: null },
    { size: 'm' },
    { shortcut: {} },
    { paths: { shell: 5 } },
    { extra: true },
  ])('refuses %j, and changes none of it', (patch) => {
    const value = { ...settings.defaults, ...patch };
    const before = structuredClone(value);
    expect(compileSettingsDefinition(settings).validate(value)).not.toEqual([]);
    expect(value).toEqual(before);
  });

  it('says where a value is wrong, by the names on the way to it, a slash in one of them included', () => {
    const { validate } = compileSettingsDefinition({
      defaults: { 'a/b~c': { value: '' } },
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['a/b~c'],
        properties: { 'a/b~c': { type: 'object', required: ['value'], properties: { value: { type: 'string' } } } },
      },
    });
    expect(validate({})).toMatchObject([{ path: ['a/b~c'], keyword: 'required' }]);
    expect(validate({ 'a/b~c': { value: 1 }, extra: true })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: ['a/b~c', 'value'], keyword: 'type' }),
        expect.objectContaining({ path: ['extra'], keyword: 'additionalProperties' }),
      ]),
    );
    expect(validate(null)).toMatchObject([{ path: [], keyword: 'type' }]);
  });
});

describe('a value that is no JSON', () => {
  const { validate } = compileSettingsDefinition({ schema: { type: 'object' }, defaults: {} });

  it.each([undefined, NaN, Infinity, new Date(), () => {}, 1n])('is refused where the schema says nothing of it: %s', (value) => {
    expect(validate({ value })).toMatchObject([{ path: ['value'], keyword: 'json' }]);
  });

  it('is one that holds itself or has holes, and none that holds the same thing twice', () => {
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    expect(validate(cycle)).toContainEqual(expect.objectContaining({ path: ['self'], keyword: 'json' }));
    const holes: unknown[] = [];
    holes.length = 1;
    expect(validate({ holes })).toContainEqual(expect.objectContaining({ path: ['holes', '0'], keyword: 'json' }));
    const repeated = { value: 'valid' };
    expect(validate({ a: repeated, b: repeated })).toEqual([]);
  });

  it('is one that JSON would drop a property of, or that runs code when it is read', () => {
    expect(validate({ list: Object.assign([], { extra: 'dropped' }) })).toMatchObject([{ path: ['list', 'extra'] }]);
    expect(validate({ [Symbol('hidden')]: true })).toMatchObject([{ keyword: 'json' }]);
    expect(validate(Object.defineProperty({}, 'hidden', { value: 'dropped' }))).toMatchObject([{ path: ['hidden'] }]);
    const accessor = Object.defineProperty({}, 'name', {
      enumerable: true,
      get() {
        throw new Error('Must not run');
      },
    });
    expect(validate(accessor)).toMatchObject([{ path: ['name'] }]);
  });
});

it('keeps the rules of two owners apart who name their schema the same', () => {
  const holding = (type: string, value: unknown): SettingsDefinition => ({
    title: 'Reused',
    schema: {
      type: 'object',
      $id: 'https://apack.dev/reused-settings',
      properties: { value: { $ref: '#/definitions/value' } },
      definitions: { value: { type } },
    },
    defaults: { value },
  });
  const words = compileSettingsDefinition(holding('string', 'text'));
  const numbers = compileSettingsDefinition(holding('number', 1));
  expect([words.validate({ value: 'text' }), numbers.validate({ value: 1 })]).toEqual([[], []]);
  expect([words.validate({ value: 1 }).length, numbers.validate({ value: 'text' }).length]).toEqual([1, 1]);
});

it('goes by the schema as it was, though its owner changes a long list in it later', () => {
  const values = Array.from({ length: 201 }, (_, i) => `value${i}`);
  const { validate } = compileSettingsDefinition({
    schema: { type: 'object', properties: { mode: { type: 'string', enum: values } } },
    defaults: { mode: 'value0' },
  });
  values[0] = 'changed';
  expect(validate({ mode: 'value0' })).toEqual([]);
  expect(validate({ mode: 'changed' })).toHaveLength(1);
});

describe('what is wrong with the settings in a manifest', () => {
  const problems = (definition: Partial<SettingsDefinition>): string[] =>
    settingsDefinitionProblems({
      ...manifest,
      settings: { assistant: { ...settings, ...definition } },
      features: { memos: { ...manifest.features.memos!, settings: { ...settings, ...definition } } },
    } satisfies PackManifest);

  it('is nothing of what the field builders made', () => expect(problems({})).toEqual([]));

  it('is said with the place of each default its schema refuses', () => {
    expect(problems({ defaults: { ...settings.defaults, name: null, limit: 26 } })).toEqual([
      'settings.assistant.defaults.name: must be string',
      'settings.assistant.defaults.limit: must be <= 25',
      'features.memos.settings.defaults.name: must be string',
      'features.memos.settings.defaults.limit: must be <= 25',
    ]);
  });

  it.each([
    [{ type: 'object', customValidation: true }, 'unknown keyword'],
    [{ type: 'object', title: 17 }, 'schema is invalid'],
    [{ type: 'object', properties: { x: { $ref: '#/definitions/missing' } } }, "can't resolve reference"],
  ])('is said of a schema that is none: %j', (schema, problem) => {
    expect(problems({ schema })).toEqual([
      expect.stringMatching(new RegExp(`^settings\\.assistant\\.schema: .*${problem}`)),
      expect.stringMatching(new RegExp(`^features\\.memos\\.settings\\.schema: .*${problem}`)),
    ]);
  });
});
