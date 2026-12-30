// What is said about a pull request: what a person writes is shown at once, is taken back by itself where GitHub refuses
// it, and is kept to be sent again until GitHub has it.
import { describe, expect, it } from 'vitest';
import { settle } from '@apackdev/sdk/testing/fe';
import { commentDrafts } from '#features/code/fe/features/pull-request/drafts.ts';
import type { Write } from '#features/code/fe/features/pull-request/discussion.ts';
import { commentOf, prOf, reviewCommentOf, startPullRequests, threadOf, type PullRequests } from './_support/pull-requests.ts';

const saidIn = (h: PullRequests) => h.said().comments?.map(({ body }) => body);
const threadsOf = (h: PullRequests) => h.said().threads.map(({ comments }) => comments.map(({ body }) => body));

/** Shows one with two comments, and a thread that a question began and an answer went on */
async function startDiscussion() {
  const h = startPullRequests();
  await h.pick(prOf(1), [commentOf(1), commentOf(2)]);
  await h.answer('readThreads', [threadOf('t', [reviewCommentOf(11, 'why?'), reviewCommentOf(12, 'because')])]);
  return h;
}

describe('what is written', () => {
  it.each<[Write, object, 'comments' | 'threads', unknown]>([
    [{ ask: 'addComment', body: 'new' }, { number: 1, body: 'new' }, 'comments', ['comment 1', 'comment 2', 'new']],
    [{ ask: 'editComment', commentId: 2, body: 'edited' }, { commentId: 2, body: 'edited' }, 'comments', ['comment 1', 'edited']],
    [{ ask: 'deleteComment', commentId: 1 }, { commentId: 1 }, 'comments', ['comment 2']],
    // GitHub takes a reply to the comment that a thread begins with, and to no other
    [
      { ask: 'replyToThread', threadId: 't', body: 'I see' },
      { number: 1, commentId: 11, body: 'I see' },
      'threads',
      [['why?', 'because', 'I see']],
    ],
    [{ ask: 'editReviewComment', commentId: 12, body: 'edited' }, { commentId: 12, body: 'edited' }, 'threads', [['why?', 'edited']]],
    [{ ask: 'deleteReviewComment', commentId: 12 }, { commentId: 12 }, 'threads', [['why?']]],
  ])('is shown and sent at once: %j', async (write, sent, where, shown) => {
    const h = await startDiscussion();
    const seen = () => (where === 'comments' ? saidIn(h) : threadsOf(h));
    const before = seen();

    h.write(write);
    expect(seen()).toEqual(shown);
    expect(h.asked(write.ask)).toEqual([{ type: write.ask, directory: '/repo', ...sent }]);

    await h.refuse(write.ask, 'refused');
    expect(seen()).toEqual(before);
    expect(h.failure()).toBe('refused');

    h.write(write);
    expect(h.failure(), 'it is asked again').toBeUndefined();
    await h.answer(write.ask);
    expect(seen(), 'taken, and there until GitHub is asked what it holds').toEqual(shown);
  });

  it('resolves a thread the same way, and reads the threads as GitHub has them then', async () => {
    const h = await startDiscussion();
    h.write({ ask: 'resolveThread', threadId: 't', isResolved: true });
    expect(h.said().threads[0]!.isResolved).toBe(true);
    expect(h.asked('resolveThread')).toEqual([{ type: 'resolveThread', directory: '/repo', threadId: 't', isResolved: true }]);

    await h.answer('resolveThread');
    await h.answer('readThreads', [threadOf('t', undefined, { isResolved: true }), threadOf('new')]);
    expect(h.said().threads.map(({ id }) => id)).toEqual(['t', 'new']);
  });

  it('is taken back by itself, after another write was answered and the comments were read again', async () => {
    const h = await startDiscussion();
    h.write({ ask: 'addComment', body: 'new one' });
    h.write({ ask: 'editComment', commentId: 2, body: 'edited' });

    await h.answer('editComment');
    await h.answer('readComments', [commentOf(1), commentOf(2, 'edited')]);
    expect(saidIn(h), 'the unanswered comment is still shown').toEqual(['comment 1', 'edited', 'new one']);

    await h.refuse('addComment', 'refused');
    expect(saidIn(h)).toEqual(['comment 1', 'edited']);
  });

  it('keeps an earlier change shown when a later one fails', async () => {
    const h = await startDiscussion();
    h.write({ ask: 'deleteComment', commentId: 1 });
    h.write({ ask: 'editComment', commentId: 2, body: 'edited' });

    await h.refuse('editComment', 'refused');

    expect(saidIn(h)).toEqual(['comment 2']);
  });
});

describe('the text of it', () => {
  it('is kept where GitHub refuses it, and let go of once GitHub has it', async () => {
    const h = await startDiscussion();
    const drafts = commentDrafts(prOf(1).url).value;
    drafts.newComment = 'hello';
    drafts.edits[2] = 'edited';
    drafts.reviewEdits[12] = 'edited there';
    drafts.replies.t = 'I see';
    const written: Write[] = [
      { ask: 'addComment', body: 'hello' },
      { ask: 'editComment', commentId: 2, body: 'edited' },
      { ask: 'editReviewComment', commentId: 12, body: 'edited there' },
      { ask: 'replyToThread', threadId: 't', body: 'I see' },
    ];
    for (const write of written) {
      h.write(write);
      await h.refuse(write.ask, 'refused');
    }
    expect(drafts).toEqual({ newComment: 'hello', edits: { 2: 'edited' }, reviewEdits: { 12: 'edited there' }, replies: { t: 'I see' } });

    for (const write of written) {
      h.write(write);
      await h.answer(write.ask);
    }
    // `undefined` is what a comment that nobody changes has
    expect(drafts).toEqual({ newComment: '', edits: {}, reviewEdits: {}, replies: {} });
  });

  it('is let go of as well where something else is looked at by then, and is kept where GitHub refused it', async () => {
    const h = await startDiscussion();
    const drafts = commentDrafts(prOf(1).url).value;
    drafts.newComment = 'hello';
    drafts.replies.t = 'I see';
    h.write({ ask: 'addComment', body: 'hello' });
    h.write({ ask: 'replyToThread', threadId: 't', body: 'I see' });
    h.send({ type: 'pr.BACK_TO_BRANCH' });

    await h.answer('addComment');
    await h.refuse('replyToThread', 'refused');
    expect(drafts).toMatchObject({ newComment: '', replies: { t: 'I see' } });
  });

  it('stays where more was typed since it was sent', async () => {
    const h = await startDiscussion();
    const drafts = commentDrafts(prOf(1).url).value;
    drafts.newComment = 'hello';
    h.write({ ask: 'addComment', body: 'hello' });
    drafts.newComment = 'hello again';

    await h.answer('addComment');

    expect(drafts.newComment).toBe('hello again');
  });

  it("stays for one comment when another's is taken", async () => {
    const h = await startDiscussion();
    const drafts = commentDrafts(prOf(1).url).value;
    drafts.edits[1] = 'same';
    h.write({ ask: 'editComment', commentId: 2, body: 'same' });

    await h.answer('editComment');

    expect(drafts.edits[1]).toBe('same');
  });
});

describe('a deletion', () => {
  const DELETE = { type: 'DELETE', write: { ask: 'deleteComment', commentId: 1 } } as const;

  it('is asked about first', async () => {
    const h = await startDiscussion();
    h.tellDiscussion(DELETE);
    expect(h.prompts.confirmations).toMatchObject([{ title: 'Delete this comment?', action: 'Delete', danger: true }]);
    expect(h.asked('deleteComment')).toEqual([]);

    await settle();
    expect(h.asked('deleteComment')).toEqual([{ type: 'deleteComment', directory: '/repo', commentId: 1 }]);
  });

  it('is none where the person says no', async () => {
    const h = startPullRequests({ confirm: false });
    await h.pick(prOf(1), [commentOf(1)]);
    h.tellDiscussion(DELETE);
    await settle();

    expect(h.asked('deleteComment')).toEqual([]);
    expect(saidIn(h)).toEqual(['comment 1']);
  });
});
