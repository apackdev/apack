// The pages as the user's scripts have them.
import { scriptServices } from '@apackdev/sdk/services';
import { expect, it } from 'vitest';
import type { PageId } from '#features/pages/entities.ts';
import type { pagesService } from '#features/pages/service.ts';
import { drawn, startPages } from '../../_support/pages.ts';

it('a script makes pages, finds them again, changes, moves and deletes them', async () => {
  await startPages();
  const { pages } = scriptServices({ from: 'pages', via: 'script:log' }) as unknown as { pages: typeof pagesService };
  const work = pages.add({ title: 'Work', tags: ['work'] });
  const log = pages.add({ title: 'Log', content: 'One' }, { target: work, position: 'inside' });
  const other = pages.add({ title: 'Log' });
  expect(pages.find(log)).toMatchObject({ title: 'Log', content: 'One' });
  expect(pages.find(pages.find(log)!.shortCode!.toLowerCase())?.id).toBe(log);
  expect(pages.findByPath(['Work', 'Log'])?.id).toBe(log);
  expect(pages.findByPath(['Log'])?.id).toBe(other);
  expect([pages.findByPath(['Work', 'None', 'Log']), pages.findByPath([]), pages.find('DOC-999')]).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
  expect(pages.list().map(({ title }) => title)).toEqual(['Work', 'Log']);

  pages.change(log, { content: `${pages.find(log)!.content}\n\nTwo`, icon: '📒' });
  pages.change(log, { icon: null });
  expect(pages.find(log)).toMatchObject({ content: 'One\n\nTwo' });
  expect(pages.find(log)).not.toHaveProperty('icon');
  expect(pages.search('two').map(({ id }) => id)).toEqual([log]);
  expect(pages.search('', 'work').map(({ id }) => id)).toEqual([work]);

  pages.move([other], { target: log, position: 'inside' });
  expect(drawn()).toBe('Work(Log(Log))');
  expect(() => pages.move([work], { target: log, position: 'inside' })).toThrow("A page can't be moved into itself");
  pages.trash([log]);
  expect(drawn()).toBe('Work');
  expect(() => pages.change(log, { title: 'Gone' })).toThrow('This page was deleted');
  expect(() => pages.add({ title: 'Lost' }, { target: 'Document-gone' as PageId, position: 'inside' })).toThrow('is gone');
});
