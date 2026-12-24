// The form that changes a pull request keeps what was typed until GitHub has taken it, for the pull request it was typed
// of, and sends only what is another than it was.
import { expect, it } from 'vitest';
import { byRole, settle } from '@apackdev/sdk/testing/fe';
import type { GhPullRequest } from '#features/pullRequests/be/types.ts';
import { pressButton } from '../../_support/on-screen.ts';
import { openPanel, textIn, write } from './_support/panel.ts';
import { detailsOf, prOf } from './_support/pull-requests.ts';

const PR = prOf(3, { body: 'as it is', rawBody: 'as it is' });

/** Shows a pull request, whose form is opened */
async function beginEdit(pr: GhPullRequest = PR) {
  const panel = await openPanel({ pr });
  await panel.showDetails(pr);
  await pressButton('Edit pull request');
  return panel;
}

it('is still there when GitHub refuses the change, and over once it has it', async () => {
  const panel = await beginEdit();
  await write('Title', 'new title');
  await pressButton('Save');
  expect(panel.asksOf('update').map(({ event }) => event)).toEqual([
    { type: 'update', directory: '/work/repo', number: 3, title: 'new title' },
  ]);

  await panel.refuse('update', 'refused');
  expect(textIn('Title')).toBe('new title');

  await pressButton('Save');
  await panel.answer('update', detailsOf({ ...PR, title: 'new title' }));
  expect(textIn('Title')).toBeUndefined();
});

it('keeps what was typed on since it was sent', async () => {
  const panel = await beginEdit();
  await write('Title', 'new title');
  await pressButton('Save');
  await write('Title', 'newer title');

  await panel.answer('update', detailsOf({ ...PR, title: 'new title' }));

  expect(textIn('Title')).toBe('newer title');
});

it('is left when another pull request is shown, and has its text back with the one it was typed of', async () => {
  const panel = await beginEdit();
  await write('Title', 'new title');
  await write('Description', 'new body');

  await panel.pick(prOf(9));
  await pressButton('Details');
  expect(textIn('Title')).toBeUndefined();

  await pressButton('Back to files');
  await panel.pick(PR);
  await pressButton('Details');
  expect([textIn('Title'), textIn('Description')]).toEqual(['new title', 'new body']);
});

it('has what was typed after a reconnect, with the branches there are by then, until it is cancelled', async () => {
  const panel = await beginEdit();
  await write('Title', 'new title');

  await panel.reconnect();
  const before = panel.asksOf('readBranches').length;
  await panel.showDetails(PR);
  expect(textIn('Title')).toBe('new title');
  expect(panel.asksOf('readBranches').length).toBeGreaterThan(before);

  await pressButton('Cancel');
  await panel.reconnect();
  await panel.showDetails(PR);
  expect(textIn('Title')).toBeUndefined();
});

it('is merged into a branch there is, which nothing is that was fetched of a pull request', async () => {
  const panel = await beginEdit();
  const branches = ['develop', 'topics/pull/7', 'pull/3', 'remotes/upstream/pull/12', 'main'];
  await panel.answer('readBranches', { branches, standing: {}, tags: [] });
  byRole('combobox', 'Merge into').click();
  await settle();
  const offered = [...document.querySelectorAll('[role="option"]')].map((option) => option.textContent!.trim());
  expect(offered).toEqual(['main', 'develop', 'topics/pull/7']);
});

it("starts from the description as it was written, not from its pictures' signed addresses", async () => {
  const written = '![shot](https://github.com/user-attachments/assets/0f1e2d3c)';
  const panel = await beginEdit(prOf(3, { body: '![shot](https://objects.example/signed?expires=1)', rawBody: written }));
  expect(textIn('Description')).toBe(written);

  await write('Title', 'retitled');
  await pressButton('Save');
  expect(panel.latestAsk('update').event, 'which did not change').toEqual({
    type: 'update',
    directory: '/work/repo',
    number: 3,
    title: 'retitled',
  });
});
