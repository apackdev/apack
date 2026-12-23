// What the commit machine holds while a commit, an amend, a tag or a reset is asked for, and what each answer
// leaves: one commit at a time, a stopped push said as stopped, and the trailers the message ends with followed as it
// is written and taken out of it when asked.
import { afterEach, expect, it } from 'vitest';
import { startCommit, type CommitHarness } from './_support.ts';

const running: CommitHarness[] = [];
const open = () => {
  const h = startCommit();
  running.push(h);
  return h;
};
afterEach(() => {
  for (const h of running.splice(0)) h.stop();
});

const sent = (h: CommitHarness, type: string) => h.asksOf(type).map((ask) => ask.event);
const commitUnderWay = (h: CommitHarness) => Boolean(h.composer().pending.commit || h.composer().pending.amend);

it('says a push that was stopped was stopped, and a push run again starts over', async () => {
  const h = open();
  h.sendRemotes({ type: 'PUSH_BRANCH' });
  h.sendRemotes({ type: 'STOP_PUSH' });
  expect(h.latestAsk('push').stopped, 'which ends git on the backend').toBe(true);
  expect(h.remotes().pending.push).toBe(false);
  expect(h.remotes().data.pushStopped).toBe(true);

  h.sendRemotes({ type: 'PUSH_BRANCH' });
  expect(h.remotes().data.pushStopped).toBe(false);
  await h.latestAsk('push').answer(undefined);
  expect(h.remotes().pending.push).toBe(false);
  expect(h.remotes().data.pushStopped).toBe(false);
});

it('asks for one commit at a time, and for another once the first is answered', async () => {
  const h = open();
  h.send({ type: 'commit.UPDATE_MESSAGE', message: 'Fix it' });

  h.sendComposer({ type: 'COMMIT', message: h.root().data.commitMessage });
  h.sendComposer({ type: 'COMMIT', message: h.root().data.commitMessage });
  h.sendComposer({ type: 'AMEND', message: 'Fix it' });
  expect(sent(h, 'commit'), 'the second click, and an amend, wait for the first').toHaveLength(1);
  expect(sent(h, 'amend')).toHaveLength(0);

  await h.latestAsk('commit').refuse('The hook refused it', { kind: 'git' });
  expect(commitUnderWay(h)).toBe(false);

  h.sendComposer({ type: 'COMMIT', message: h.root().data.commitMessage });
  expect(sent(h, 'commit')).toHaveLength(2);
  await h.latestAsk('commit').answer({});
  expect(commitUnderWay(h)).toBe(false);
  expect(h.root().data.commitMessage).toBe('');
});

it('keeps what was typed for the next commit while this one ran', async () => {
  const h = open();
  const trailer = { key: 'Signed-off-by', value: 'B' };
  h.send({ type: 'commit.UPDATE_MESSAGE', message: 'Fix it\n' });
  h.sendComposer({ type: 'COMMIT', message: h.root().data.commitMessage });
  h.send({ type: 'commit.UPDATE_MESSAGE', message: 'Next\n\nSigned-off-by: B' });
  await h.latestAsk('readTrailers').answer([trailer]);

  await h.latestAsk('commit').answer({});

  expect(h.root().data.commitMessage).toBe('Next\n\nSigned-off-by: B');
  expect(h.composer().data.trailers, 'and what it ends with is still shown').toEqual([trailer]);

  h.sendComposer({ type: 'AMEND', message: 'Next\n\nSigned-off-by: B' });
  h.send({ type: 'commit.UPDATE_MESSAGE', message: 'And another' });
  await h.latestAsk('amend').answer({});
  expect(h.root().data.commitMessage).toBe('And another');
});

it('clears the message an amend took, and keeps one typed since an amend that took none', async () => {
  const h = open();
  h.send({ type: 'commit.UPDATE_MESSAGE', message: 'Say it better\n' });
  h.sendComposer({ type: 'AMEND', message: 'Say it better' });
  await h.latestAsk('amend').answer({});
  expect(h.root().data.commitMessage).toBe('');

  h.sendComposer({ type: 'AMEND' });
  h.send({ type: 'commit.UPDATE_MESSAGE', message: 'Next' });
  await h.latestAsk('amend').answer({});
  expect(h.root().data.commitMessage).toBe('Next');
});

it('holds an amend as a commit until it is answered, by its amend or by the question it needs', async () => {
  const h = open();
  h.sendComposer({ type: 'AMEND' });
  expect(h.composer().pending.amend).toBe(true);
  await h.latestAsk('amend').refuse('The last commit is already pushed.', { kind: 'published' });
  expect(commitUnderWay(h), 'the user is asked').toBe(false);
  expect(h.open().data.rewriteConfirmation?.message).toBe('The last commit is already pushed.');

  h.send({ type: 'commit.CONFIRM_REWRITE' });
  expect(sent(h, 'amend').at(-1)).toMatchObject({ evenIfPublished: true });
  expect(h.composer().pending.amend).toBe(true);
  await h.latestAsk('amend').answer({});
  expect(commitUnderWay(h)).toBe(false);
});

it('asks for a commit of the message as written, its trailers included, which the backend leaves out as the settings say', () => {
  const h = open();
  h.send({ type: 'commit.UPDATE_MESSAGE', message: 'feat: a thing\n\nCo-Authored-By: Someone <someone@example.com>\n' });

  h.sendComposer({ type: 'COMMIT', message: h.root().data.commitMessage });

  expect(sent(h, 'commit').map((event) => event.message)).toEqual(['feat: a thing\n\nCo-Authored-By: Someone <someone@example.com>']);
});

it("asks for a message's trailers once its last paragraph changes, and never for a message of one paragraph", async () => {
  const h = open();
  const asked = () => sent(h, 'readTrailers').map((event) => event.message);

  for (const message of ['f', 'fe', 'feat', 'feat\n', 'feat\n\n']) h.send({ type: 'commit.UPDATE_MESSAGE', message });
  expect(asked(), 'a subject has no trailers').toEqual([]);

  h.send({ type: 'commit.UPDATE_MESSAGE', message: 'feat\n\nCo-authored-by: A' });
  h.send({ type: 'commit.UPDATE_MESSAGE', message: 'feat: a thing\n\nCo-authored-by: A' });
  expect(asked(), 'typing in the subject asks nothing again').toEqual(['feat\n\nCo-authored-by: A']);

  await h.latestAsk('readTrailers').answer([{ key: 'Co-authored-by', value: 'A' }]);
  expect(h.composer().data.trailers).toEqual([{ key: 'Co-authored-by', value: 'A' }]);

  h.send({ type: 'commit.UPDATE_MESSAGE', message: 'feat: a thing' });
  expect(h.composer().data.trailers, 'one paragraph left has none').toEqual([]);
});

it('takes trailers read of a paragraph the message no longer ends with for none', async () => {
  const h = open();
  h.send({ type: 'commit.UPDATE_MESSAGE', message: 'feat\n\nCo-authored-by: A' });
  h.send({ type: 'commit.UPDATE_MESSAGE', message: 'feat\n\nCo-authored-by: AB' });

  await h.asksOf('readTrailers')[0]!.answer([{ key: 'Co-authored-by', value: 'A' }]);

  expect(h.composer().data.trailers).toEqual([]);
});

it('takes a trailer out of the message as it still is, and asks again what it ends with', async () => {
  const h = open();
  const message = 'feat\n\nCo-authored-by: A\nSigned-off-by: B';
  h.send({ type: 'commit.UPDATE_MESSAGE', message });

  h.sendComposer({ type: 'REMOVE_TRAILER', message, trailer: { key: 'Co-authored-by', value: 'A' } });
  expect(sent(h, 'removeTrailer')).toEqual([
    { type: 'removeTrailer', directory: '/work/one', message, trailer: { key: 'Co-authored-by', value: 'A' } },
  ]);

  await h.latestAsk('removeTrailer').answer('feat\n\nSigned-off-by: B');
  expect(h.root().data.commitMessage).toBe('feat\n\nSigned-off-by: B');
  expect(
    sent(h, 'readTrailers')
      .map((event) => event.message)
      .at(-1),
  ).toBe('feat\n\nSigned-off-by: B');
});

it('leaves a message changed since a trailer was asked to be taken out of it as it was changed', async () => {
  const h = open();
  h.send({ type: 'commit.UPDATE_MESSAGE', message: 'feat\n\nCo-authored-by: A' });
  h.sendComposer({ type: 'REMOVE_TRAILER', message: 'feat\n\nCo-authored-by: A', trailer: { key: 'Co-authored-by', value: 'A' } });
  h.send({ type: 'commit.UPDATE_MESSAGE', message: 'feat: more\n\nCo-authored-by: A' });

  await h.latestAsk('removeTrailer').answer('feat');

  expect(h.root().data.commitMessage).toBe('feat: more\n\nCo-authored-by: A');
});

it('holds a tag pushed or deleted busy until its own answer, and keeps the tag last pushed', async () => {
  const h = open();
  h.sendRemotes({ type: 'PUSH_TAG', name: 'v1' });
  expect(h.remotes().data.tagBusy).toEqual({ name: 'v1', action: 'push' });

  await h.latestAsk('pushTag').answer(undefined);
  expect(h.remotes().data).toMatchObject({ tagBusy: null, tagPushed: { name: 'v1' } });

  h.sendRemotes({ type: 'DELETE_TAG', name: 'v1' });
  await h.latestAsk('deleteTag').refuse('no such tag', { kind: 'git' });
  expect(h.remotes().data.tagBusy, 'refused: no longer busy').toBeNull();
});

it('holds a reset busy until it is answered', async () => {
  const h = open();
  h.sendHistory({ type: 'RESET_TO_COMMIT', hash: 'abc1234' });
  expect(h.history().data.resettingTo).toBe('abc1234');

  await h.latestAsk('resetToCommit').answer({});
  expect(h.history().data.resettingTo).toBeNull();
});

it('confirms a published history rewrite directly on commit without bouncing through composer', async () => {
  const h = open();
  h.sendHistory({ type: 'REWRITE_COMMIT', hash: 'abc1234', action: 'reword', message: 'Better subject' });
  await h.latestAsk('rewriteCommit').refuse('This commit is already pushed.', { kind: 'published' });
  expect(h.open().data.rewriteConfirmation).toEqual({
    message: 'This commit is already pushed.',
    request: { type: 'commit.REWRITE_COMMIT', hash: 'abc1234', action: 'reword', message: 'Better subject', evenIfPublished: undefined },
  });

  h.send({ type: 'commit.CONFIRM_REWRITE' });
  expect(h.open().data.rewriteConfirmation).toBeNull();
  expect(sent(h, 'rewriteCommit').at(-1)).toMatchObject({
    hash: 'abc1234',
    action: 'reword',
    message: 'Better subject',
    evenIfPublished: true,
  });
  await h.latestAsk('rewriteCommit').answer({});
});
