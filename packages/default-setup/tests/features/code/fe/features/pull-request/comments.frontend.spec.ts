// What is said about a pull request as it is drawn: a form keeps what was typed until GitHub has it, for the pull request
// it was typed on, and is still there when the panel is drawn again.
import { expect, it, onTestFinished, vi } from 'vitest';
import { settle } from '@apackdev/sdk/testing/fe';
import { button, press } from '../../../../../_support/page.ts';
import { pressButton } from '../../_support/on-screen.ts';
import { buttons, openPanel, part, pressChoice, textIn, write } from './_support/panel.ts';
import { commentOf, prOf, reviewCommentOf, threadOf } from './_support/pull-requests.ts';

const PR = prOf(1);

/** Shows a pull request with a comment of the person's and one of somebody else's, and a thread about a line */
async function openComments() {
  const panel = await openPanel({ pr: PR, confirm: true });
  const show = () =>
    panel.showDetails(
      PR,
      [commentOf(2, 'first'), commentOf(3, 'second', { author: { login: 'reviewer' }, viewerDidAuthor: false })],
      [threadOf('T1', [reviewCommentOf(11, 'why?')])],
    );
  await show();
  return { ...panel, show };
}

/** Presses a button of a comment, or of a thread */
async function pressIn(name: string, label: string) {
  const found = [...part(name).querySelectorAll('button')].find(
    (one) => (one.getAttribute('aria-label') ?? one.textContent?.trim()) === label,
  );
  if (!found) throw new Error(`"${name}" has no button "${label}"`);
  found.click();
  await settle();
}

it('keeps a new comment when it is refused, and is empty once it is taken', async () => {
  const panel = await openComments();
  await write('New comment', 'hello');
  await pressButton('Comment');
  expect(panel.latestAsk('addComment').event).toMatchObject({ number: 1, body: 'hello' });

  await panel.refuse('addComment', 'refused');
  expect(textIn('New comment')).toBe('hello');

  await pressButton('Comment');
  await panel.answer('addComment');
  expect(textIn('New comment')).toBe('');
});

it('sends nothing while there is nothing to send, or while what was sent is under way', async () => {
  const panel = await openComments();
  expect(button('Comment').disabled).toBe(true);
  await write('New comment', '  \n');
  expect(button('Comment').disabled).toBe(true);

  await write('New comment', 'hello');
  await pressButton('Comment');
  await pressButton('Comment');
  expect(panel.asksOf('addComment')).toHaveLength(1);
});

it("goes on changing a comment until GitHub has that, whatever comes of another's", async () => {
  const panel = await openComments();
  await pressIn('Comment by me', 'Edit comment');
  expect(textIn('Comment')).toBe('first');
  await write('Comment', 'changed');
  await pressButton('Save');
  expect(panel.latestAsk('editComment').event).toMatchObject({ commentId: 2, body: 'changed' });
  await panel.refuse('editComment', 'refused');
  expect(textIn('Comment')).toBe('changed');

  await write('New comment', 'another');
  await pressButton('Comment');
  await panel.answer('addComment');
  expect(textIn('Comment')).toBe('changed');

  await pressButton('Save');
  await panel.answer('editComment');
  expect(textIn('Comment')).toBeUndefined();
});

it("changes and deletes the person's own alone, and asks before it deletes", async () => {
  const panel = await openComments();
  const of = (name: string) => [...part(name).querySelectorAll('button')].map((one) => one.getAttribute('aria-label'));
  expect(of('Comment by me')).toEqual(['Edit comment', 'Delete comment…']);
  expect(of('Comment by reviewer')).toEqual([]);

  await pressIn('Comment by me', 'Delete comment…');
  expect(panel.prompts.confirmations).toMatchObject([{ title: 'Delete this comment?', danger: true }]);
  expect(panel.latestAsk('deleteComment').event).toMatchObject({ commentId: 2 });
});

it('has what was being written when it is drawn again', async () => {
  const panel = await openComments();
  await write('New comment', 'a new one');
  await pressIn('Comment by me', 'Edit comment');
  await write('Comment', 'an old one, changed');

  await panel.reconnect();
  await panel.show();
  expect([textIn('Comment'), textIn('New comment')]).toEqual(['an old one, changed', 'a new one']);
});

it('has the reply and the change of a review when it is drawn again, their thread open', async () => {
  const panel = await openComments();
  await pressChoice('Reviews (1)');
  expect(buttons(), 'a thread is folded until it is opened').not.toContain('Reply');
  part('Review comments on a.ts').querySelector('button')!.click();
  await settle();
  await pressIn('Comment by me', 'Edit comment');
  await write('Comment', 'why not?');
  await pressButton('Reply');
  await write('Reply', 'because');

  await panel.reconnect();
  await panel.show();
  expect([textIn('Comment'), textIn('Reply')]).toEqual(['why not?', 'because']);
});

it('is empty for another pull request, and has its text back for the one it was typed on', async () => {
  const panel = await openComments();
  await write('New comment', 'about the first');

  await panel.pick(prOf(9));
  await pressButton('Details');
  expect(textIn('New comment')).toBe('');

  await pressButton('Back to files');
  await panel.pick(PR);
  await pressButton('Details');
  expect(textIn('New comment')).toBe('about the first');
});

it("changes a comment from what was written, not from its pictures' signed addresses, and shows the picture large", async () => {
  const written = '![shot](https://github.com/user-attachments/assets/0f1e2d3c)';
  const signed = 'https://objects.example/signed?expires=1';
  const panel = await openPanel({ pr: PR });
  await panel.showDetails(PR, [commentOf(2, `![shot](${signed})`, { rawBody: written })]);

  part('Comment by me').querySelector<HTMLElement>('.pr-text > div')!.click();
  await settle();
  expect(document.querySelector<HTMLImageElement>('[role="dialog"] img')?.src).toBe(signed);
  await press('Escape');
  await settle();

  await pressIn('Comment by me', 'Edit comment');
  expect(textIn('Comment')).toBe(written);
});

it('says how long ago it was said, which goes on by itself', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date('2026-11-14T00:01:00Z') });
  onTestFinished(() => void vi.useRealTimers());
  await openComments();
  expect(part('Comment by me').textContent).toContain('1m ago');

  vi.advanceTimersByTime(4 * 60_000);
  await settle();
  expect(part('Comment by me').textContent).toContain('5m ago');
});

it('takes no comment on one that is over', async () => {
  const merged = { ...PR, state: 'MERGED' as const };
  const panel = await openPanel({ pr: merged });
  await panel.showDetails(merged);
  expect(part('Comments').textContent).toContain('No comments');
  expect(textIn('New comment')).toBeUndefined();
});

it.each([
  ['Whole file', { subjectType: 'FILE', line: null }],
  ['Line 7', { line: 7 }],
  ['Lines 3 to 7', { startLine: 3, line: 7 }],
  // The lines a comment was made on are gone since
  ['Line 5', { line: null, originalLine: 5 }],
] as const)('says of a thread that it is about "%s", with the lines it was made on', async (place, more) => {
  const panel = await openPanel({ pr: PR });
  await panel.showDetails(PR, [], [threadOf('T1', undefined, { ...more, diffHunk: '@@ -1 +1 @@\n-was\n+is' })]);
  await pressChoice('Reviews (1)');
  const thread = part('Review comments on a.ts');
  expect(thread.textContent).toContain(place);
  expect(thread.textContent).toContain('Unresolved');

  thread.querySelector('button')!.click();
  await settle();
  expect([...thread.querySelectorAll('pre span')].map((line) => line.textContent)).toEqual(['@@ -1 +1 @@', '-was', '+is']);
});

it('folds a thread as it is resolved', async () => {
  const panel = await openComments();
  await pressChoice('Reviews (1)');
  part('Review comments on a.ts').querySelector('button')!.click();
  await settle();
  await pressButton('Resolve');

  expect(panel.latestAsk('resolveThread').event).toMatchObject({ threadId: 'T1', isResolved: true });
  expect(part('Review comments on a.ts').textContent).toContain('Resolved');
  expect(buttons()).not.toContain('Unresolve');
});
