// What a developer is told of a query that read a type's rows one by one: which code asked it, and what its pack declares to
// have the database look them up.
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Ears } from '@apackdev/sdk/ears';
import { _factsOf } from '@apackdev/sdk/runtime/internals';
import { openDatabaseStore } from '../../src/database/open.ts';
import { removeTempDirs, tempDir } from './fixtures.ts';

afterEach(removeTempDirs);

/** What is said of `read` over so many tasks, whose `state` alone is indexed */
function saidOf(rows: number, read: (ears: Ears) => unknown): string[] {
  const warnings: string[] = [];
  const text = { type: 'string' } as const;
  const rules = { entities: { Task: { fields: { title: text, state: text }, indexes: ['state'] } }, relations: {} };
  using store = openDatabaseStore({
    path: path.join(tempDir('unindexed-warning-'), 'db'),
    schema: { dataRules: () => rules, rowFacts: _factsOf(rules) },
    warn: (message) => warnings.push(message),
  });
  store.engine.batch((batch) => {
    for (let i = 0; i < rows; i++) batch.create('Task', { title: `Task ${i}`, state: 'open', createdAt: 1, updatedAt: 1 });
  });
  read(store.ears);
  return warnings;
}

describe('a query that read many rows one by one', () => {
  it('is told of with the code that asked it and the index to declare', () => {
    expect(saidOf(2_500, ({ query }) => query.of('Task').where('title', 'Task 7').ids())).toEqual([
      expect.stringMatching(
        /^A query read 2500 rows of Task one by one \(.*unindexed-warning\.spec\.ts.*\)\. The entity's `indexed: \['title'\]` would have the database look them up$/,
      ),
    ]);
  });

  it('is told of with the other declaration where it looked for a part of a text', () => {
    expect(saidOf(2_500, ({ query }) => query.of('Task').where('title', { contains: 'sk 7' }).ids())).toEqual([
      expect.stringContaining("`substrings: ['title']`"),
    ]);
  });

  it('is nothing to tell of when the rows are few, or an index was there', () => {
    expect(saidOf(500, ({ query }) => query.of('Task').where('title', 'Task 7').ids())).toEqual([]);
    expect(saidOf(2_500, ({ query }) => query.of('Task').where('state', 'closed').ids())).toEqual([]);
  });
});
