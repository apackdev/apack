// The pull requests there are to pick from: read when they are looked at, a page at a time, and only those that are asked
// for now.
import { expect, it } from 'vitest';
import { prOf, startPullRequests, type PullRequests } from './_support/pull-requests.ts';

const page = (numbers: number[], next: string | null) => ({ prs: numbers.map((number) => prOf(number)), next });
const listed = (h: PullRequests) => h.list().data.prs.map(({ number }) => number);

it('is read when it is looked at, a page at a time, with each pull request once', async () => {
  const h = startPullRequests();
  h.send({ type: 'repository.CHANGED' });
  expect(h.asked('list'), 'nobody sees the list while it is shut').toEqual([]);

  h.tellList({ type: 'READ' });
  expect(h.asked('list')).toEqual([{ type: 'list', directory: '/repo', state: 'open' }]);
  await h.answer('list', page([9, 8], 'C1'));
  expect(h.list().data).toMatchObject({ next: 'C1', isRead: true });

  h.tellList({ type: 'READ_MORE' });
  h.tellList({ type: 'READ_MORE' });
  expect(h.asked('list').slice(1), 'one page at a time').toEqual([{ type: 'list', directory: '/repo', state: 'open', after: 'C1' }]);
  // One opened between the two pages moved #8 onto the second
  await h.answer('list', page([8, 7], null));
  expect(listed(h)).toEqual([9, 8, 7]);

  h.tellList({ type: 'READ_MORE' });
  expect(h.asked('list'), 'none after the last').toHaveLength(2);
});

it('is read from its start each time it is looked at, and holds what it had until then', async () => {
  const h = startPullRequests();
  h.tellList({ type: 'READ' });
  await h.answer('list', page([9], 'C1'));
  h.tellList({ type: 'READ_MORE' });
  const more = h.latestAsk('list');

  h.tellList({ type: 'READ' });
  h.tellList({ type: 'READ_MORE' });
  expect(more.stopped).toBe(true);
  expect(h.asked('list'), 'where the next page begins is not known').toHaveLength(3);
  expect(listed(h)).toEqual([9]);
  await h.answer('list', page([10, 9], null));
  expect(listed(h)).toEqual([10, 9]);
});

it("takes only the page asked for what it shows: a state or a search of another drops the one before's", async () => {
  const h = startPullRequests();
  h.tellList({ type: 'READ' });
  await h.answer('list', page([9], 'C1'));
  h.tellList({ type: 'READ_MORE' });
  const more = h.latestAsk('list');

  h.tellList({ type: 'SHOW_STATE', state: 'merged' });
  expect(h.list().data).toMatchObject({ state: 'merged', prs: [], isRead: false });
  expect(more.stopped, "the open list's next page is no longer waited on").toBe(true);

  h.tellList({ type: 'SEARCH', query: '  flaky ' });
  expect(h.asked('list').at(-1)).toEqual({ type: 'list', directory: '/repo', state: 'merged', query: 'flaky' });
  h.tellList({ type: 'SEARCH', query: 'flaky' });
  h.tellList({ type: 'SHOW_STATE', state: 'merged' });
  expect(h.asked('list'), 'the same is not asked again').toHaveLength(4);
  await h.answer('list', page([3], null));
  expect(h.list().data).toMatchObject({ state: 'merged', query: 'flaky', isRead: true });
  expect(listed(h)).toEqual([3]);
});

it('says why a page could not be read', async () => {
  const h = startPullRequests();
  h.tellList({ type: 'READ' });
  await h.refuse('list', "Couldn't reach GitHub");
  expect(h.list().pending.first, 'and is no longer being read').toBe(false);
  expect(h.failure()).toBe("Couldn't reach GitHub");
});
