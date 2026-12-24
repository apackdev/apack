// The panel holds what a repository asks to be trusted for with the refusal it came in: the programs git would run for
// it, or who owns it. Trusting it names what that refusal named, and the status that was never read is asked for once
// the repository is trusted.
import { expect, it } from 'vitest';
import { startCommit } from './_support/commit.ts';

const trust = {
  repository: '/work/repo/.git',
  asks: [{ kind: 'hook' as const, name: 'pre-commit', file: '/work/repo/.git/hooks/pre-commit' }],
};
const PROGRAMS = { kind: 'git', code: 'untrusted', trust };
const OWNER = { kind: 'git', code: 'unsafe-ownership', ownership: { directory: '/mnt/shared/repo' } };

const REFUSALS = [
  {
    what: 'the programs it runs',
    refusal: PROGRAMS,
    event: 'commit.TRUST_REPOSITORY',
    ask: 'trustRepository',
    named: { repository: '/work/repo/.git' },
  },
  // The backend asks git which path, so the window names only the folder it shows
  { what: 'who owns it', refusal: OWNER, event: 'commit.TRUST_OWNERSHIP', ask: 'trustOwnership', named: {} },
] as const;

it.each(REFUSALS)('says the person trusts a repository for $what, and then reads its status', async ({ refusal, event, ask, named }) => {
  const h = startCommit();
  await h.refresh().refuse('This repository is not trusted.', refusal);
  expect(h.open().data.failure).toMatchObject({ code: refusal.code });

  h.send({ type: event });
  expect(h.latestAsk(ask).event).toEqual({ type: ask, directory: '/work/one', ...named });
  const reads = h.asksOf('readStatus').length;
  await h.latestAsk(ask).answer(undefined);

  expect(h.open().data.failure).toBeNull();
  expect(h.asksOf('readStatus')).toHaveLength(reads + 1);
});

it.each(REFUSALS)('says nothing of trust for $what where nothing was refused for it', ({ event, ask }) => {
  const h = startCommit();
  h.send({ type: event });
  expect(h.asksOf(ask)).toEqual([]);
});
