// What the search across everything finds in Pages.
import { expect, it } from 'vitest';
import { create } from '#features/pages/doors.ts';
import { search } from '#features/pages/offers.ts';
import { startPages } from '../../_support/pages.ts';

it('finds the pages that have the words, with what opens each and where the words are', async () => {
  await startPages();
  const plans = create('Document', { title: 'Garden plans', icon: '🌱', content: '# Spring\n\nPlant the **tomatoes** early' }).id();
  const untitled = create('Document', { content: 'tomatoes, basil' }).id();
  create('Document', { title: 'Taxes', content: 'due in April' });

  const found = search({ text: 'tomat', limit: 5 });
  expect(found.toSorted((a, b) => a.title.localeCompare(b.title))).toEqual([
    {
      id: plans,
      title: 'Garden plans',
      icon: '🌱',
      titleMarks: [],
      detail: 'Plant the tomatoes early',
      detailMarks: [[10, 18]],
      open: { type: 'OPEN_ENTITY', id: plans },
    },
    {
      id: untitled,
      title: 'Untitled',
      titleMarks: [],
      detail: 'tomatoes, basil',
      detailMarks: [[0, 8]],
      open: { type: 'OPEN_ENTITY', id: untitled },
    },
  ]);
  expect(search({ text: 'tomat', limit: 1 })).toHaveLength(1);
});

it('finds the pages that were open last before anything is typed', async () => {
  await startPages();
  for (const seenAt of [3, 9, undefined]) create('Document', { title: String(seenAt), seenAt });
  expect(search({ text: ' ', limit: 5 }).map(({ title }) => title)).toEqual(['9', '3']);
});
