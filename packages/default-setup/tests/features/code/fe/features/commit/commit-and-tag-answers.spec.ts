// What the panel holds while a commit, an amend, a tag or a reset is asked for, and what each answer leaves: one commit
// at a time, a question before what is already pushed is changed, and the trailers the message ends with followed as it
// is written and taken out of it when asked.
import { expect, it } from 'vitest';
import { settle } from '@apackdev/sdk/testing/fe';
import { startCommit, type CommitHarness } from './_support/commit.ts';

const sent = (h: CommitHarness, ask: string) => h.asksOf(ask).map(({ event }) => event);
const type = (h: CommitHarness, message: string) => h.tell('composer', { type: 'TYPED', message });
const messageOf = (h: CommitHarness) => h.part('composer').data.message;
const isCommitting = (h: CommitHarness) => h.part('composer').pending.commit || h.part('composer').pending.amend;

it('asks for one commit at a time, and for another once the first is answered', async () => {
  const h = startCommit();
  type(h, 'Fix it');

  h.tell('composer', { type: 'COMMIT' });
  h.tell('composer', { type: 'COMMIT' });
  h.tell('composer', { type: 'AMEND' });
  expect(sent(h, 'commit'), 'the second click, and an amend, wait for the first').toHaveLength(1);
  expect(sent(h, 'amend')).toHaveLength(0);

  await h.latestAsk('commit').refuse('The hook refused it', { kind: 'git' });
  expect(isCommitting(h)).toBe(false);
  expect(messageOf(h), 'the message is still there for the next try').toBe('Fix it');

  h.tell('composer', { type: 'COMMIT' });
  expect(sent(h, 'commit')).toHaveLength(2);
  await h.latestAsk('commit').answer({});
  expect(isCommitting(h)).toBe(false);
  expect(messageOf(h)).toBe('');
});

it('asks for no commit without a message', () => {
  const h = startCommit();
  type(h, ' \n');
  h.tell('composer', { type: 'COMMIT' });
  expect(sent(h, 'commit')).toEqual([]);
});

it('keeps what was typed for the next commit while this one ran', async () => {
  const h = startCommit();
  const trailer = { key: 'Signed-off-by', value: 'B' };
  type(h, 'Fix it\n');
  h.tell('composer', { type: 'COMMIT' });
  type(h, 'Next\n\nSigned-off-by: B');
  await h.latestAsk('readTrailers').answer([trailer]);

  await h.latestAsk('commit').answer({});

  expect(messageOf(h)).toBe('Next\n\nSigned-off-by: B');
  expect(h.part('composer').data.trailers, 'and what it ends with is still shown').toEqual([trailer]);

  h.tell('composer', { type: 'AMEND' });
  type(h, 'And another');
  await h.latestAsk('amend').answer({});
  expect(messageOf(h)).toBe('And another');
});

it('clears the message an amend took, and keeps one typed since an amend that took none', async () => {
  const h = startCommit();
  type(h, 'Say it better\n');
  h.tell('composer', { type: 'AMEND' });
  expect(sent(h, 'amend').at(-1)).toEqual({ type: 'amend', directory: '/work/one', message: 'Say it better' });
  await h.latestAsk('amend').answer({});
  expect(messageOf(h)).toBe('');

  h.tell('composer', { type: 'AMEND' });
  expect(sent(h, 'amend').at(-1), "the last commit's own message stays").toEqual({ type: 'amend', directory: '/work/one' });
  type(h, 'Next');
  await h.latestAsk('amend').answer({});
  expect(messageOf(h)).toBe('Next');
});

const PUSHED = 'The last commit is already pushed.';

it('asks before it amends a commit that is already pushed, and amends it where the person says so', async () => {
  const h = startCommit();
  const said = Promise.withResolvers<boolean>();
  const { confirm } = h.prompts;
  h.prompts.confirm = async (question) => (await confirm(question)) && said.promise;
  type(h, 'Say it better');
  h.tell('composer', { type: 'AMEND' });
  expect(isCommitting(h)).toBe(true);

  await h.latestAsk('amend').refuse(PUSHED, { kind: 'published' });
  expect(isCommitting(h), 'the person is asked').toBe(false);
  expect(h.prompts.confirmations).toMatchObject([{ text: PUSHED, action: 'Amend anyway', danger: true }]);
  expect(h.open().data.failure, 'a question is no failure').toBeNull();

  said.resolve(true);
  await settle();
  expect(sent(h, 'amend').at(-1)).toMatchObject({ message: 'Say it better', evenIfPublished: true });
  expect(isCommitting(h)).toBe(true);
  await h.latestAsk('amend').answer({});
  expect(messageOf(h)).toBe('');
});

it.each<[string, (h: CommitHarness) => void, string]>([
  ['an amend', (h) => h.tell('composer', { type: 'AMEND' }), 'amend'],
  ['a rewrite', (h) => h.tell('history', { type: 'REWRITE', hash: 'abc1234', action: 'drop' }), 'rewriteCommit'],
  ['an undo', (h) => h.tell('recovery', { type: 'UNDO_LAST' }), 'undoLast'],
])('leaves a commit that is already pushed as it is where the person refuses %s', async (_what, start, ask) => {
  const h = startCommit({ confirm: false });
  start(h);
  await h.latestAsk(ask).refuse(PUSHED, { kind: 'published' });
  await settle();

  expect(h.prompts.confirmations).toMatchObject([{ text: PUSHED }]);
  expect(sent(h, ask)).toHaveLength(1);
});

it('rewrites a commit that is already pushed as it was asked to, once the person says so', async () => {
  const h = startCommit();
  h.tell('history', { type: 'START_REWORD', hash: 'abc1234' });
  h.tell('history', { type: 'REWRITE', hash: 'abc1234', action: 'reword', message: 'Better subject' });
  await h.latestAsk('rewriteCommit').refuse('This commit is already pushed.', { kind: 'published' });
  await settle();

  expect(sent(h, 'rewriteCommit').at(-1)).toMatchObject({
    hash: 'abc1234',
    action: 'reword',
    message: 'Better subject',
    evenIfPublished: true,
  });
  await h.latestAsk('rewriteCommit').answer({});
  expect(h.part('history').data.rewording, 'nothing of it is left to write').toBeNull();
});

it('takes back the last write that can be, even one already pushed once the person says so', async () => {
  const h = startCommit();
  type(h, 'Fix it');
  h.tell('composer', { type: 'COMMIT' });
  await h.latestAsk('commit').answer({ undoable: { id: 'u1', summary: 'Commit abc1234' } });
  expect(h.part('recovery').data.lastUndoable).toEqual({ id: 'u1', summary: 'Commit abc1234' });

  h.tell('recovery', { type: 'UNDO_LAST' });
  await h.latestAsk('undoLast').refuse(PUSHED, { kind: 'published' });
  await settle();
  expect(sent(h, 'undoLast').at(-1)).toMatchObject({ evenIfPublished: true });

  await h.latestAsk('undoLast').answer({ undoable: null });
  expect(h.part('recovery').data.lastUndoable).toBeNull();
});

it('asks for a commit of the message as written, its trailers included, which the backend leaves out as the settings say', () => {
  const h = startCommit();
  type(h, 'feat: a thing\n\nCo-Authored-By: Someone <someone@example.com>\n');

  h.tell('composer', { type: 'COMMIT' });

  expect(sent(h, 'commit').map(({ message }) => message)).toEqual(['feat: a thing\n\nCo-Authored-By: Someone <someone@example.com>']);
});

it("asks for a message's trailers once its last paragraph changes, and never for a message of one paragraph", async () => {
  const h = startCommit();
  const lastAsked = () => String(sent(h, 'readTrailers').at(-1)?.message).split('\n\n').at(-1);

  for (const message of ['f', 'fe', 'feat', 'feat\n', 'feat\n\n']) type(h, message);
  expect(sent(h, 'readTrailers'), 'a subject has no trailers').toEqual([]);

  type(h, 'feat\n\nCo-authored-by: A');
  type(h, 'feat: a thing\n\nCo-authored-by: A');
  expect(sent(h, 'readTrailers'), 'typing in the subject asks nothing again').toHaveLength(1);
  expect(lastAsked()).toBe('Co-authored-by: A');

  await h.latestAsk('readTrailers').answer([{ key: 'Co-authored-by', value: 'A' }]);
  expect(h.part('composer').data.trailers).toEqual([{ key: 'Co-authored-by', value: 'A' }]);

  type(h, 'feat: a thing');
  expect(h.part('composer').data.trailers, 'one paragraph left has none').toEqual([]);
});

it('takes trailers read of a paragraph the message no longer ends with for none', async () => {
  const h = startCommit();
  type(h, 'feat\n\nCo-authored-by: A');
  type(h, 'feat\n\nCo-authored-by: AB');

  await h.asksOf('readTrailers')[0]!.answer([{ key: 'Co-authored-by', value: 'A' }]);

  expect(h.part('composer').data.trailers).toEqual([]);
});

it('takes a trailer out of the message as it still is, and asks again what it ends with', async () => {
  const h = startCommit();
  const message = 'feat\n\nCo-authored-by: A\nSigned-off-by: B';
  type(h, message);

  h.tell('composer', { type: 'REMOVE_TRAILER', trailer: { key: 'Co-authored-by', value: 'A' } });
  expect(sent(h, 'removeTrailer')).toEqual([
    { type: 'removeTrailer', directory: '/work/one', message, trailer: { key: 'Co-authored-by', value: 'A' } },
  ]);

  await h.latestAsk('removeTrailer').answer('feat\n\nSigned-off-by: B');
  expect(messageOf(h)).toBe('feat\n\nSigned-off-by: B');
  expect(sent(h, 'readTrailers').at(-1)?.message).toMatch(/\n\nSigned-off-by: B$/);
});

it('leaves a message changed since a trailer was asked to be taken out of it as it was changed', async () => {
  const h = startCommit();
  type(h, 'feat\n\nCo-authored-by: A');
  h.tell('composer', { type: 'REMOVE_TRAILER', trailer: { key: 'Co-authored-by', value: 'A' } });
  type(h, 'feat: more\n\nCo-authored-by: A');

  await h.latestAsk('removeTrailer').answer('feat');

  expect(messageOf(h)).toBe('feat: more\n\nCo-authored-by: A');
});

it('holds a tag pushed or deleted busy until its own answer, and says once it is on the remote', async () => {
  const h = startCommit();
  h.tell('remotes', { type: 'PUSH_TAG', name: 'v1' });
  expect(h.part('remotes')).toMatchObject({ data: { tagBusy: 'v1' }, pending: { pushTag: true } });
  expect(h.prompts.notices).toEqual([]);

  await h.latestAsk('pushTag').answer(undefined);
  expect(h.part('remotes').data.tagBusy).toBeNull();
  expect(h.prompts.notices).toMatchObject([{ kind: 'success', title: 'Pushed tag v1' }]);

  h.tell('remotes', { type: 'DELETE_TAG', name: 'v1' });
  await h.latestAsk('deleteTag').refuse('no such tag', { kind: 'git' });
  expect(h.part('remotes').data.tagBusy, 'refused: no longer busy').toBeNull();
  expect(h.open().data.failure?.message).toBe('no such tag');
});

it('holds a reset busy until it is answered', async () => {
  const h = startCommit();
  h.tell('history', { type: 'RESET_TO', hash: 'abc1234' });
  expect(h.part('history').data.resettingTo).toBe('abc1234');

  await h.latestAsk('resetToCommit').answer({});
  expect(h.part('history').data.resettingTo).toBeNull();
});
