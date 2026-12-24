// How far along a push, a pull or a checkout is: the panel holds what git last said until the command is answered
import { expect, it, vi } from 'vitest';
import type { MadeAsk } from '../../_support/asks.ts';
import { startCommit } from './_support/commit.ts';

const WRITING = { during: 'push', stage: 'Writing objects', percent: 42 } as const;

it.each<[string, (push: MadeAsk) => Promise<void>, object]>([
  ['it is pushed', (push) => push.answer(undefined), { kind: 'success', title: 'Pushed 2 commits' }],
  [
    'git refuses it',
    (push) => push.refuse("Couldn't push: the remote is ahead", { kind: 'git' }),
    { kind: 'error', title: "Couldn't push: the remote is ahead" },
  ],
])('holds how far along a push is, as its ask says, and says so and lets go of it once %s', async (_when, end, notice) => {
  const h = startCommit();
  h.tell('remotes', { type: 'PUSH', commits: 2 });

  h.latestAsk('push').tell(WRITING);
  await vi.waitFor(() => expect(h.open().data.progress).toEqual(WRITING));

  await end(h.latestAsk('push'));
  expect(h.open().data.progress).toBeNull();
  expect(h.part('remotes').pending.push).toBe(false);
  expect(h.prompts.notices).toEqual([notice]);
});

// A branch that follows none is published by its first push, whatever that brings along
it.each([
  ['a branch that was published', { type: 'PUSH', commits: null }, 'push', 'Branch published'],
  ['a pull', { type: 'PULL', commits: 1 }, 'pull', 'Pulled 1 commit'],
  ['a pull with nothing to bring', { type: 'PULL', commits: 0 }, 'pull', 'Already up to date'],
] as const)('says what became of %s', async (_what, event, ask, title) => {
  const h = startCommit();
  h.tell('remotes', event);
  await h.latestAsk(ask).answer(undefined);
  expect(h.prompts.notices.map((notice) => notice.title)).toEqual([title]);
});
