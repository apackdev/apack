// A watch hears an answer at first and each other one after it, never within a write, and goes on after a read that throws.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppEars, EARS, OpenEars, Watching } from '../../src/ears/index.ts';
import { _openTestDatabase } from '../../src/testing/index.ts';

let data: OpenEars;
let ears: AppEars;
let watching: Watching[] = [];
const caughtUp = () => Promise.all(watching.map((each) => each.caughtUp({ soon: true })));

beforeEach(() => {
  data = _openTestDatabase({
    entityTypes: ['Note', 'Other'],
    rowRules: { Note: { fields: { size: { type: 'number' } } }, Other: { fields: {} } },
  });
  ears = data.ears;
});
afterEach(() => {
  for (const each of watching) each.stop();
  watching = [];
});

const watch = <T>(read: () => T, heard: Parameters<typeof ears.watch<T>>[1]) => {
  const each = ears.watch(read, heard, { label: 'test' });
  watching.push(each);
  return each;
};
const sizes = () =>
  ears.query
    .of('Note')
    .all(['size'])
    .map(({ size }) => size);

it('hears what is there, then each answer that differs, with the commit it is of', async () => {
  const heard: Array<[unknown, number]> = [];
  const each = watch(sizes, (value, commit) => void heard.push([value, commit]));
  await caughtUp();
  expect(heard).toEqual([[[], ears.lastCommit()]]);
  const id = ears.create('Note', { size: 1 });
  expect(heard, 'nothing within the turn of a write').toHaveLength(1);
  await caughtUp();
  expect(heard[1]).toEqual([[1], ears.lastCommit()]);

  ears.create('Other');
  ears.update(id, { size: 1 });
  await caughtUp();
  expect(heard, "the same answer isn't heard again").toHaveLength(2);

  // One beside it, which hears what the stopped one would have
  const beside: unknown[] = [];
  watch(sizes, (value) => beside.push(value));
  await caughtUp();
  each.stop();
  ears.update(id, { size: 2 });
  await caughtUp();
  expect(beside).toEqual([[1], [2]]);
  expect(heard).toHaveLength(2);
});

it('compares what it read by what is in it: lists, objects, maps and dates', async () => {
  const id = ears.create('Note', { size: 1 });
  let heard = 0;
  let isOther = false;
  watch(
    () => ({
      all: ears.query.of('Note').groupCounts('size').size,
      map: new Map([['a', { on: new Date(isOther ? 1 : 0) }]]),
      list: [new Set([1])],
    }),
    () => void heard++,
  );
  await caughtUp();
  ears.update(id, { size: 2 });
  await caughtUp();
  expect(heard).toBe(1);
  isOther = true;
  ears.update(id, { size: 3 });
  await caughtUp();
  expect(heard).toBe(2);
});

it('tells of a read that threw, and of the answer it has again after that, though it is the one from before', async () => {
  const heard: unknown[] = [];
  let id: EARS.EntityId | undefined;
  watch(
    () => {
      if (ears.query.of('Note').exists()) throw new Error('cannot');
      return 'none';
    },
    { next: (value) => heard.push(value), error: (error) => heard.push((error as Error).message) },
  );
  await caughtUp();
  id = ears.create('Note', { size: 1 });
  await caughtUp();
  ears.destroy(id);
  await caughtUp();
  expect(heard).toEqual(['none', 'cannot', 'none']);
});

it('logs a read that threw where nobody hears of it', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    watch(
      () => {
        ears.query.of('Note').count();
        throw new Error('cannot');
      },
      () => {},
    );
    await caughtUp();
    expect(errors.mock.calls.flat().join(' ')).toContain('The watch "test" failed: Error: cannot');
  } finally {
    errors.mockRestore();
  }
});

it('ends with the database, without a word', async () => {
  const heard: unknown[] = [];
  watch(sizes, { next: (value) => heard.push(value), error: (error) => heard.push(error) });
  await caughtUp();
  data.engine.admin.close();
  await caughtUp();
  expect(heard).toEqual([[]]);
});
