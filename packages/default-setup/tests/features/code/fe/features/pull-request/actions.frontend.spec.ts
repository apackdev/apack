// What is offered of a pull request, as it stands: the merge or what is in its way, a checkout, and what is left to do
// once it is over.
import { expect, it } from 'vitest';
import type { GhPullRequest } from '#features/pullRequests/be/types.ts';
import { button } from '../../../../../_support/page.ts';
import { byTestId, choose, offered, pressButton, said } from '../../_support/on-screen.ts';
import { buttons, openPanel } from './_support/panel.ts';
import { prOf } from './_support/pull-requests.ts';

/** Shows the pull request of a branch, which is the one that is checked out unless a case names another */
async function openActions(more: Partial<GhPullRequest> = {}, branch?: string) {
  const pr = prOf(3, more);
  const panel = await openPanel({ pr, confirm: true, ...(branch && { status: { branch } }) });
  await panel.showDetails(pr);
  return panel;
}

it('merges in the way that is chosen, once', async () => {
  const panel = await openActions();
  await pressButton('Merge method');
  expect(offered()).toEqual(['Create a merge commit', 'Squash and merge', 'Rebase and merge']);
  await choose('Squash and merge');
  await pressButton('Squash');
  await pressButton('Squash');

  expect(panel.asksOf('merge').map(({ event }) => event.method)).toEqual(['squash']);
  expect(button('Squash').getAttribute('aria-busy')).toBe('true');
});

it('says what is in the way of a merge, with the checks that are', async () => {
  const checks = ['build', 'lint', 'types', 'unit', 'e2e', 'docs'].map((name) => ({ name, status: 'COMPLETED', conclusion: 'TIMED_OUT' }));
  await openActions({ mergeStateStatus: 'BLOCKED', statusCheckRollup: [{ name: 'fine', conclusion: 'SUCCESS' }, ...checks] });
  expect(buttons(), 'it is merged in no way').not.toContain('Merge method');

  await pressButton("Can't merge: checks failed");
  expect([...document.querySelectorAll('[aria-label="Checks"] li')].map((one) => one.textContent)).toEqual([
    ...['build', 'lint', 'types', 'unit', 'e2e'].map((name) => `${name}timed out`),
    '+1 more',
  ]);
  expect(said(), 'which of them GitHub asks for is not known, so none is called required').toContain(
    'Push a fix, or run the checks again on GitHub.',
  );
});

it('checks out a pull request that is not, once', async () => {
  const panel = await openActions({}, 'another');
  await pressButton('Check out');
  await pressButton('Check out');
  expect(panel.asksOf('checkout').map(({ event }) => event.number)).toEqual([3]);
  expect(byTestId('pr-checkout')?.getAttribute('aria-busy')).toBe('true');
});

it.each([
  ['of this repository, by its name', {}, undefined],
  ["of a fork, by its number: its branch's name says nothing", { headInRemote: false }, 'pr/3'],
])('does not offer the checkout of the one that is checked out, %s', async (_which, more, branch) => {
  await openActions(more, branch);
  expect(buttons()).not.toContain('Check out');
});

it('offers what is left to do once it is over: the way back, and the branch, asked about first', async () => {
  const panel = await openActions({ state: 'MERGED' });
  expect(said()).toContain('Merged');
  expect(buttons()).toContain('Check out base branch');
  expect(buttons()).not.toContain('Close');
  await pressButton('Delete branch…');
  expect(panel.prompts.confirmations).toMatchObject([{ title: 'Delete feature-3 on GitHub?' }]);
  expect(panel.latestAsk('deleteBranch').event).toMatchObject({ number: 3 });
});

it("doesn't offer to delete a branch of another repository", async () => {
  await openActions({ state: 'CLOSED', headInRemote: false }, 'pr/3');
  expect(buttons()).toContain('Check out base branch');
  expect(buttons()).not.toContain('Delete branch…');
});
