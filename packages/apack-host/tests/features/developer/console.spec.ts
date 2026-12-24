// The console: what its code sees, what comes back of the result, and how a result is shown.
import { beforeEach, describe, expect, it } from 'vitest';
import { boundEars } from '@apackdev/sdk/ears';
import { resetTestData, startTestRuntime } from '@apackdev/sdk/testing';
import { shapeOf, type CodeRequest } from '../../../src/features/developer/data.ts';
import { QueryTooLongError, runCode } from '../../../src/features/developer/be/console.ts';

startTestRuntime();
beforeEach(() => resetTestData());

const query = (code: string, more: Partial<CodeRequest> = {}) => runCode({ kind: 'query', code, ...more });
const transaction = (code: string) => runCode({ kind: 'transaction', code });
const addFolder = (name: string) => boundEars().create('Collection', { name }).id();

describe('running code', () => {
  it('answers what a query returns, and how long it took', async () => {
    addFolder('Main');
    const { result, count, ms } = await query('return query(EARS.Entity.Collection).pick(["name"]).map((folder) => folder.name)');
    expect({ result, count }).toEqual({ result: ['Main'], count: 1 });
    expect(ms).toBeGreaterThan(0);
  });

  it('lets a transaction write and a query only read', async () => {
    const write = `return create(EARS.Entity.Collection, { name: 'New' }).id()`;
    await expect(query(write)).rejects.toThrow('create is not defined');
    const { result } = await transaction(write);
    expect(boundEars().query('Collection').ids()).toEqual([result]);
  });

  it('says that a query was put together and never asked, rather than showing an empty object', async () => {
    await expect(query('return query(EARS.Entity.Collection).limit(3)')).rejects.toThrow('This query was not run.');
  });

  it('stops a query that would hold up the app for good', async () => {
    await expect(runCode({ kind: 'query', code: 'while (true) {}' }, 100)).rejects.toThrow(QueryTooLongError);
    // The engine still answers and takes writes
    addFolder('After');
    await expect(query('return query(EARS.Entity.Collection).count()')).resolves.toMatchObject({ result: 1 });
  });

  it('waits for a query that waits itself', async () => {
    await expect(query('return Promise.resolve(3)')).resolves.toMatchObject({ result: 3 });
  });
});

describe('what comes back', () => {
  it.each<[string, object]>([
    ['return 0', { result: 0 }],
    ['return false', { result: false }],
    ['return ""', { result: '' }],
    ['return null', { result: null }],
    ['return []', { result: [], count: 0 }],
    ['return new Set([1, 2])', { result: [1, 2], count: 2 }],
    ['return { at: new Map([["a", 10n]]) }', { result: { at: { a: '10' } } }],
    ['return [undefined, 1]', { result: [null, 1], count: 2 }],
    ['', {}],
  ])('of `%s` is %j', async (code, answer) => {
    const { ms: _ms, ...rest } = await query(code || 'const nothing = 1');
    expect(rest).toEqual(answer);
  });

  it('is the first items of a long list, when only so many are wanted', async () => {
    const code = 'return Array.from({ length: 5000 }, (_, index) => index)';
    await expect(query(code, { limit: 3 })).resolves.toMatchObject({ result: [0, 1, 2], count: 5000 });
    expect((await query(code)).result).toHaveLength(5000);
  });

  it('is as much as fits, of items that are large', async () => {
    const code = 'return Array.from({ length: 10 }, () => "x".repeat(3_000_000))';
    const { result, count } = await query(code, { limit: 100 });
    expect(result).toHaveLength(2);
    expect(count).toBe(10);
    expect((await query(code)).result).toHaveLength(10);
  });

  it('is only its size, when it is one thing that is too large', async () => {
    const large = '"x".repeat(9_000_000)';
    expect(await query(`return ${large}`, { limit: 100 })).toEqual({ size: 9_000_002, ms: expect.any(Number) });
    expect(await query(`return [${large}, 1]`, { limit: 100 })).toEqual({ count: 2, size: 9_000_002, ms: expect.any(Number) });
  });
});

describe('how a result is shown', () => {
  const show = (result: unknown) => shapeOf(result, (name) => name === 'Flow');

  it('is a table of rows, with a column for every field any of them has', () => {
    const rows = [
      { id: 'Flow-a', label: 'One' },
      { id: 'x-1', steps: [1] },
    ];
    expect(show(rows)).toEqual({
      kind: 'rows',
      fields: ['id', 'label', 'steps'],
      rows: [
        { id: 'Flow-a', value: rows[0], cells: [{ kind: 'row', text: 'Flow-a' }, { kind: 'text', text: 'One' }, null] },
        { value: rows[1], cells: [{ kind: 'text', text: 'x-1' }, null, { kind: 'list', text: '[1]' }] },
      ],
    });
  });

  it('is a list of values, when they are not all objects', () => {
    expect(show(['a', 1, null])).toMatchObject({ kind: 'values', cells: [{ text: 'a' }, { text: '1' }, { kind: 'null' }] });
    expect(show([{ a: 1 }, null])).toMatchObject({ kind: 'values', cells: [{ kind: 'object' }, { kind: 'null' }] });
    expect(show([])).toEqual({ kind: 'values', cells: [] });
  });

  it.each([0, false, ''])('is the value %j, not nothing', (value) => {
    expect(show(value)).toMatchObject({ kind: 'value', cell: { text: String(value) } });
  });

  it('is one object', () => {
    expect(show({ ids: ['Flow-a'], visited: 3 })).toEqual({ kind: 'object', value: { ids: ['Flow-a'], visited: 3 } });
  });

  it('is how the database found the rows, for an explained query', async () => {
    addFolder('Main');
    const { result } = await query('return query(EARS.Entity.Collection).orderBy("name").explain()');
    expect(show(result)).toMatchObject({
      kind: 'explanation',
      found: 1,
      stages: expect.arrayContaining([expect.objectContaining({ stage: expect.any(String) })]),
    });
  });
});
