import { describe, expect, it } from 'vitest';
import { hasWords, searchHits } from '#features/scripts/model/search.ts';

describe('what is found', () => {
  it('has every word that was typed, in any of its texts and in any order', () => {
    expect(hasWords('threads OPEN', 'Morning summary', undefined, 'What is open in the threads')).toBe(true);
    expect(hasWords('threads closed', 'Morning summary', 'What is open in the threads')).toBe(false);
    expect(hasWords('', 'Morning summary')).toBe(true);
  });

  it('is listed with those first that have the words in their name, up to as many as are shown', () => {
    const items = [
      { id: '1', label: 'Ask', description: 'Then notify' },
      { id: '2', label: 'Notify', category: 'Tell' },
      { id: '3', label: 'Commit', category: 'Notify' },
      { id: '4', label: 'Other' },
    ];
    expect(searchHits(items, { text: 'notify', limit: 9 }, 'Script').map(({ id }) => id)).toEqual(['2', '1', '3']);
    expect(searchHits(items, { text: 'notify', limit: 2 }, 'Script')).toEqual([
      { id: '2', title: 'Notify', open: { type: 'PAGE.GO', name: 'Script', params: { id: '2' } } },
      { id: '1', title: 'Ask', detail: 'Then notify', open: { type: 'PAGE.GO', name: 'Script', params: { id: '1' } } },
    ]);
  });
});
