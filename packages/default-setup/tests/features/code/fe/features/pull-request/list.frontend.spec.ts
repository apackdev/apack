// The list to pick a pull request from, as it is drawn: what it asks for as a person looks for one, and what it says of
// those it has.
import { afterEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { byRole, settle } from '@apackdev/sdk/testing/fe';
import { button, focused, press } from '../../../../../_support/page.ts';
import { pressButton, row, rows, said } from '../../_support/on-screen.ts';
import { buttons, openPanel, pressChoice } from './_support/panel.ts';
import { detailsOf, prOf } from './_support/pull-requests.ts';

afterEach(() => {
  vi.useRealTimers();
});

const NONE = 'Choose a pull request…';

/** Opens the list, and answers its first page */
async function openList(prs = [prOf(9), prOf(8)], next: string | null = null) {
  const panel = await openPanel();
  await pressButton(NONE);
  await panel.answer('list', { prs, next });
  return panel;
}

it('is read as it opens, by how they stand, and a page at a time', async () => {
  const panel = await openList([prOf(9), prOf(8, { isDraft: true })], 'C1');
  expect(rows('Pull requests')).toEqual(['#9 PR 9', '#8 PR 8']);
  expect(row('Pull requests', '#8 PR 8').textContent, 'how one stands that is not simply open').toContain('Draft');

  await pressButton('Show more');
  await panel.answer('list', { prs: [prOf(7)], next: null });
  expect(rows('Pull requests')).toHaveLength(3);
  expect(buttons(), 'none after the last').not.toContain('Show more');

  await pressChoice('Merged');
  expect(panel.latestAsk('list').event).toMatchObject({ state: 'merged' });
  await panel.answer('list', { prs: [], next: null });
  expect(said()).toContain('No merged pull requests');
  await pressChoice('All');
  await panel.answer('list', { prs: [], next: null });
  expect(said()).toContain('No pull requests');
});

it('offers no more while it is read from its start again, whose next page is another', async () => {
  const panel = await openList([prOf(9)], 'C1');
  await press('Escape');
  await settle();
  await pressButton(NONE);
  expect(rows('Pull requests'), 'what was read last is there until then').toEqual(['#9 PR 9']);
  expect(buttons()).not.toContain('Show more');

  await panel.answer('list', { prs: [prOf(9)], next: 'C2' });
  expect(buttons()).toContain('Show more');
});

it('searches once typing pauses, or at once with Enter, and says when nothing matches', async () => {
  const panel = await openList();
  const box = byRole('searchbox', 'Search pull requests or enter a number') as HTMLInputElement;
  vi.useFakeTimers();
  const type = async (text: string) => {
    box.value = text;
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTick();
  };
  const searches = () => panel.asksOf('list').flatMap(({ event }) => event.query ?? []);
  for (const text of ['f', 'fl', 'flaky']) await type(text);
  vi.advanceTimersByTime(299);
  expect(searches()).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(searches()).toEqual(['flaky']);

  await type('42');
  box.focus();
  await press('Enter');
  expect(searches()).toEqual(['flaky', '42']);
  vi.useRealTimers();

  await panel.answer('list', { prs: [], next: null });
  expect(said()).toContain('Nothing matches “42”');
});

it('is closed by picking one, which is shown, and has the focus where it was', async () => {
  const panel = await openList();
  row('Pull requests', '#8 PR 8').click();
  await vi.waitFor(() => expect(panel.latestAsk('readDetails').event).toMatchObject({ number: 8 }));
  expect(document.querySelector('[role="tree"]')).toBeNull();
  expect(focused()).toBe(NONE);

  await panel.answer('readDetails', detailsOf(prOf(8)));
  expect(buttons()).toContain('Pull request: #8 PR 8');
});

it('is opened and left from the keyboard: the search has the focus, and its button has it back', async () => {
  await openPanel();
  button(NONE).focus();
  await press('Enter');
  await settle();
  expect(focused()).toBe('Search pull requests or enter a number');

  await press('Escape');
  await settle();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(focused()).toBe(NONE);
});
