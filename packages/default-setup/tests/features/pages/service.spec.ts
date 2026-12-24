// The pages as the user's scripts have them.
import type { ScriptServices } from '@apackdev/sdk/define';
import { scriptServices } from '@apackdev/sdk/services';
import { expect, it } from 'vitest';
import type { PageId } from '#features/pages/entities.ts';
import { create } from '#generated/ears.ts';
import { packId } from '#generated/ref.ts';
import { drawn, startPages } from '../../_support/pages.ts';
import { enforceWriterUnits } from '../../storage-work.ts';

/** What a script is handed */
const script = () => scriptServices({ from: packId, via: 'script:log' }) as unknown as ScriptServices;

it('a script makes pages, finds them again, changes, moves and deletes them', async () => {
  await startPages();
  // Each of them is a unit of its own, as a script is in none
  using _units = enforceWriterUnits();
  const { pages } = script();
  const work = pages.add({ title: 'Work', tags: ['work'] });
  const log = pages.add({ title: 'Log', content: 'One' }, { target: work, position: 'inside' });
  const other = pages.add({ title: 'Log' });
  expect(pages.find(log)).toMatchObject({ title: 'Log', content: 'One' });
  expect(pages.find(pages.find(log)!.shortCode!.toLowerCase())?.id).toBe(log);
  expect(pages.findByPath(['Work', 'Log'])?.id).toBe(log);
  expect(pages.findByPath(['Log'])?.id).toBe(other);
  expect(new Set(pages.findByTitle('Log').map(({ id }) => id))).toEqual(new Set([log, other]));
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
  expect(pages.findByTitle('Log')).toEqual([]);
  expect(() => pages.change(log, { title: 'Gone' })).toThrow('This page was deleted');
  expect(() => pages.add({ title: 'Lost' }, { target: 'Document-gone' as PageId, position: 'inside' })).toThrow(
    'The destination page no longer exists',
  );
});

it('says a page to whoever can’t open it: its text and its tasks, or where a folder on disk is', async () => {
  await startPages();
  const { pages } = script();
  const trip = pages.add({ title: 'Trip', content: 'Two days.\n' });
  const pack = pages.add({ title: 'Pack', completed: false }, { target: trip });
  pages.add({ title: 'Not a task' }, { target: trip });
  pages.add({ title: 'Book', completed: true }, { target: trip });
  pages.add({ title: '', completed: true }, { target: pack });
  expect(pages.asText(trip)).toBe('--- Page: Trip ---\nTwo days.\n\n- [ ] Pack\n  - [x] Untitled\n- [x] Book\n---');
  expect(pages.asText(pack)).toBe('--- Page: Pack ---\n- [x] Untitled\n---');
  const folder = create('Document', { title: 'Linked', path: '/work/linked' }).id();
  expect(pages.asText(folder)).toBe('[Folder: Linked → /work/linked]');
  pages.trash([trip]);
  expect(pages.asText(trip)).toBeUndefined();
});
