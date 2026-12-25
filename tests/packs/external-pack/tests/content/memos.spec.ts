import { describe, expect, it } from 'vitest';
import { importContent } from '@apackdev/tools/testing/harness';
import { query, transact, write } from '#generated/ears.ts';
import { memoQueries } from '../../src/features/memos/be/repository.ts';

describe('memo content', () => {
  it('is what its Markdown files and its own compiler hold', async () => {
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

  it('is written over what somebody made of it when that is to be replaced, and only then', async () => {
    await importContent({ keys: ['memos'] });
    const text = () => memoQueries.all().map((memo) => memo.text);
    const [memo] = query('Memo').pickAll();
    transact(() => write(memo!.id).set('text', 'mine'));
    expect(await importContent({ keys: ['memos'], mode: 'keep-existing' })).toEqual({ memos: { created: 0, updated: 0, skipped: 1 } });
    expect(text()).toEqual(['mine']);
    expect(await importContent({ keys: ['memos'], mode: 'replace-on-collision' })).toEqual({
      memos: { created: 0, updated: 1, skipped: 0 },
    });
    expect(text()).toEqual(['Written from markdown\n']);
  });
});
