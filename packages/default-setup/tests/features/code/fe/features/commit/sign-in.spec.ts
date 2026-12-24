// A push or a pull the remote refused for want of a sign-in: the panel keeps what can be done about it with the
// error, sets git's sign-in up when the user signs in to GitHub, and then runs the command again.
import { expect, it } from 'vitest';
import { startCommit } from './_support/commit.ts';

const GITHUB = { host: 'github.com', kind: 'github' } as const;
const REFUSED = 'Failed: the remote asked for a sign-in';
const NO_SIGN_IN = 'Sign in to GitHub to give git a sign-in for github.com.';

async function panelRefused(during: 'push' | 'pull') {
  const h = startCommit();
  h.tell('remotes', { type: during === 'pull' ? 'PULL' : 'PUSH', commits: 1 });
  await h.latestAsk(during).refuse(REFUSED, { kind: 'git', code: 'authentication', during, signIn: GITHUB });
  h.reset();
  return h;
}

it('keeps what can be done about a sign-in with the error, and lets go of both together', async () => {
  const h = await panelRefused('push');
  expect(h.open().data.failure).toMatchObject({ message: REFUSED, during: 'push', signIn: GITHUB });

  h.send({ type: 'commit.DISMISS_ERROR' });
  expect(h.open().data.failure).toBeNull();
});

it('asks for the sign-in to be set up for the host, and is busy with it until it is answered', async () => {
  const h = await panelRefused('push');

  h.tell('remotes', { type: 'SET_UP_SIGN_IN', host: 'github.com', interrupted: { during: 'push', commits: 1 } });

  expect(h.latestAsk('setUpSignIn').event, 'with the push that was refused, which a refusal of this one names again').toEqual({
    type: 'setUpSignIn',
    directory: '/work/one',
    host: 'github.com',
    during: 'push',
  });
  expect(h.part('remotes').pending.signIn).toBe(true);

  await h.latestAsk('setUpSignIn').refuse(NO_SIGN_IN, { kind: 'git', code: 'authentication', signIn: GITHUB });
  expect(h.part('remotes').pending.signIn, 'a setup that failed is answered too').toBe(false);
  expect(h.open().data.failure?.message).toBe(NO_SIGN_IN);
});

it.each(['push', 'pull'] as const)('runs the %s again once git can sign in, and clears the error', async (during) => {
  const h = await panelRefused(during);
  h.tell('remotes', { type: 'SET_UP_SIGN_IN', host: 'github.com', interrupted: { during, commits: 1 } });

  await h.latestAsk('setUpSignIn').answer(undefined);

  expect(h.asked()).toEqual(['setUpSignIn', during]);
  expect(h.open().data.failure).toBeNull();
  expect(h.part('remotes').pending.signIn).toBe(false);
  expect(h.part('remotes').pending[during]).toBe(true);
});

it('runs nothing again when the sign-in was not for a push or a pull', async () => {
  const h = startCommit();
  h.tell('remotes', { type: 'SET_UP_SIGN_IN', host: 'github.com' });

  await h.latestAsk('setUpSignIn').answer(undefined);

  expect(h.asked()).toEqual(['setUpSignIn']);
});

it('runs the push again when the error was dismissed while the sign-in was being set up', async () => {
  const h = await panelRefused('push');
  h.tell('remotes', { type: 'SET_UP_SIGN_IN', host: 'github.com', interrupted: { during: 'push', commits: 1 } });
  h.send({ type: 'commit.DISMISS_ERROR' });

  await h.latestAsk('setUpSignIn').answer(undefined);

  expect(h.asked()).toEqual(['setUpSignIn', 'push']);
});
