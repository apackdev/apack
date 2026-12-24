import { describe, expect, it } from 'vitest';
import { importContent } from '@apackdev/testing/harness';
import { memoQueries } from '../../src/features/memos/be/repository.ts';

describe('memo content', () => {
  it('content memos from its markdown format and its compiler module format', async () => {
    const counts = await importContent();
    // This pack's memos, among what else it has
    expect(counts).toMatchObject({
      memos: { created: 1, updated: 0, skipped: 0 },
      'quick-memos': { created: 1, updated: 0, skipped: 0 },
    });
    expect(
      memoQueries
        .all()
        .map((memo) => memo.text)
        .sort(),
    ).toEqual(['Written by a compiler module', 'Written from markdown\n']);
  });

  it('starts each test from an empty database and skips unchanged rows on a re-apply', async () => {
    expect(memoQueries.all()).toEqual([]);
    await importContent({ keys: ['memos'] });
    expect(await importContent({ keys: ['memos'] })).toEqual({ memos: { created: 0, updated: 0, skipped: 1 } });
  });
});
