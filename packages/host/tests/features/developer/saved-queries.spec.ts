import { beforeEach, expect, it } from 'vitest';
import { resetTestData, startTestRuntime } from '@apackdev/sdk/testing';
import { HOST_ENTITIES } from '../../../src/app-state/index.ts';
import { deleteRow } from '../../../src/features/developer/be/data.ts';
import { findSavedQueries, saveQuery } from '../../../src/features/developer/be/saved-queries.ts';

startTestRuntime({ rowRules: HOST_ENTITIES });
beforeEach(() => resetTestData());

it('keeps code by its name, one for each kind, and replaces what the name held', () => {
  const kept = saveQuery({ name: 'Unread', kind: 'query', code: 'return 1' });
  saveQuery({ name: 'Unread', kind: 'transaction', code: 'return 2' });
  saveQuery({ name: 'all', kind: 'query', code: 'return 3' });

  expect(saveQuery({ name: 'Unread', kind: 'query', code: 'return 4' })).toBe(kept);

  expect(findSavedQueries().map(({ name, kind, code }) => [name, kind, code])).toEqual([
    ['all', 'query', 'return 3'],
    ['Unread', 'query', 'return 4'],
    ['Unread', 'transaction', 'return 2'],
  ]);
  deleteRow({ id: kept });
  expect(findSavedQueries()).toHaveLength(2);
});
