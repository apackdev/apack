// What the flows are told of pages.
import { manualClock } from '@apackdev/tools/testing/harness';
import { expect, it } from 'vitest';
import { pagesService } from '#features/pages/service.ts';
import { answered } from '../../_support/asks.ts';
import { hearFlowEvents } from '../../_support/flow-events.ts';
import { startPages } from '../../_support/pages.ts';

it('that one was created, by the user or by a script', async () => {
  const { run } = await startPages();
  const heard = hearFlowEvents();
  const mine = await answered(run.add({ page: { title: 'Plans' } }));
  const dropped = await answered(
    run.addPages({
      files: [
        { name: 'one.md', text: '1' },
        { name: 'two.md', text: '2' },
      ],
    }),
  );
  const theirs = pagesService.add({});
  expect(heard).toEqual([
    ['page.created', { pageId: mine, title: 'Plans' }],
    ['page.created', { pageId: dropped[0], title: 'one' }],
    ['page.created', { pageId: dropped[1], title: 'two' }],
    ['page.created', { pageId: theirs, title: 'Untitled' }],
  ]);
});

it('which tags one gained, by the user or by a script', async () => {
  const { run } = await startPages();
  const id = await answered(run.add({ page: { title: 'Plans', tags: ['work'] } }));
  const heard = hearFlowEvents();
  await answered(run.change({ id, changes: { tags: ['work', 'ask', 'soon'] } }));
  await answered(run.change({ id, changes: { tags: ['work'], icon: '🌱' } }));
  pagesService.change(id, { tags: ['ask'] });
  const tagged = (tag: string) => ['page.tagged', { pageId: id, title: 'Plans', tag }];
  expect(heard).toEqual([tagged('ask'), tagged('soon'), tagged('ask')]);
});

it('that the user changed one, once they have left it alone for a while', async () => {
  const clock = manualClock();
  const { run } = await startPages({ client: 'window', clock });
  const id = await answered(run.add({ page: { title: 'Plans' } }));
  const heard = hearFlowEvents();
  await answered(run.save({ id, field: 'content', text: 'One', base: '' }));
  await clock.run(20_000);
  await answered(run.save({ id, field: 'content', text: 'One, two', base: 'One' }));
  await answered(run.change({ id, changes: { icon: '🌱' } }));
  await clock.run(29_000);
  expect(heard).toEqual([]);
  await clock.run(2_000);
  expect(heard).toEqual([['page.changed', { pageId: id, title: 'Plans' }]]);
});

it('nothing of what a script changes in one, nor of one that is deleted meanwhile', async () => {
  const clock = manualClock();
  const { run } = await startPages({ client: 'window', clock });
  const [kept, gone] = [pagesService.add({ title: 'Kept' }), pagesService.add({ title: 'Gone' })];
  const heard = hearFlowEvents();
  pagesService.change(kept, { content: 'By a script' });
  await answered(run.save({ id: gone, field: 'content', text: 'One', base: '' }));
  await answered(run.trash({ ids: [gone] }));
  await clock.run(60_000);
  expect(heard).toEqual([]);
});

it('nothing of what the user changed before all of the data was replaced', async () => {
  const clock = manualClock();
  const { run, send } = await startPages({ client: 'window', clock });
  const id = await answered(run.add({ page: { title: 'Plans' } }));
  const heard = hearFlowEvents();
  await answered(run.save({ id, field: 'content', text: 'One', base: '' }));
  send({ type: 'DATA_REPLACED', by: 'restore' });
  await clock.run(60_000);
  expect(heard).toEqual([]);
});
