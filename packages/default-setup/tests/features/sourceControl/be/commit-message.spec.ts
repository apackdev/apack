// The message for a commit that the panel has written: what the agent is asked, and what is taken of its answer.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { startApp } from '@apackdev/tools/testing/harness';
import { writeCommitMessage } from '#features/sourceControl/be/commit-message.ts';
import { answered, refused } from '../../../_support/asks.ts';
import { writeAnew } from '../../../_support/shipped-scripts.ts';
import { agentsAtWork } from '../../agents/be/_support/agents-at-work.ts';

const work = agentsAtWork();
const { signal } = new AbortController();

beforeEach(() => writeAnew('commit-message', 'return `Describe ${params.diff} on ${params.branch} of ${params.repoName}`'));

const write = (diff = '+a line') => writeCommitMessage({ diff, branch: 'main', repoName: 'house', signal });
/** What the agent was asked last */
const asked = () => work.agents.journal().findLast((entry) => entry.asked)?.asked;

it('is asked for with the change, the branch and the repository', async () => {
  work.agents.answerOneShotsWith('feat: a line\n\n- One more\n');
  expect(await write()).toBe('feat: a line\n\n- One more');
  expect(asked()).toContain('Describe +a line on main of house');
});

it.each([
  ['a fence', '```text\nfeat: a line\n```'],
  ['words before it', "Sure! Here's a commit message:\n\nfeat: a line"],
  ['words before a fence', 'Here is the commit message:\n```\nfeat: a line\n```'],
  ['quotes', '"feat: a line"'],
])('is taken out of %s', async (_, answer) => {
  work.agents.answerOneShotsWith(answer);
  expect(await write()).toBe('feat: a line');
});

it.each(['fix: read "a" and `b`\n\nSure of it: `b`', '"Save" also saves "all"'])(
  'keeps what looks like a wrapping and is the message',
  async (message) => {
    work.agents.answerOneShotsWith(message);
    expect(await write()).toBe(message);
  },
);

it('is asked for with the start of a change that is very long', async () => {
  await write('x'.repeat(50_000));
  expect(asked()).toContain(`${'x'.repeat(40_000)}\n... (truncated) on main`);
});

it('says why there is none', async () => {
  await expect(write(' \n')).rejects.toThrow('There are no changes');
  work.agents.answerOneShotsWith('```\n\n```');
  await expect(write()).rejects.toThrow("The agent's answer had no commit message");
  work.agents.answerOneShotsWith('\n');
  await expect(write()).rejects.toThrow("didn't answer");
});

it('is about what is staged, and about every change where nothing is', async () => {
  const git = (...args: string[]) =>
    execFileWhileWorking('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: work.folder });
  const write = (words: string) => ['a', 'b'].forEach((name) => writeFileSync(join(work.folder, name), `${name} ${words}\n`));
  await git('init', '--quiet', '--initial-branch=main');
  write('begins');
  await git('add', '.');
  await git('commit', '--quiet', '-m', 'first');
  const app = await startApp({ systems: ['sourceControl'] });
  await app.connect();
  const generate = () => app.ask('sourceControl', 'generateMessage', { directory: work.folder }, { client: 'c-main' });

  expect(await refused(generate())).toMatchObject({ kind: 'git', message: 'There are no changes to write a commit message for.' });
  expect(asked()).toBeUndefined();

  write('changed');
  work.agents.answerOneShotsWith('feat: both');
  expect(await answered(generate())).toBe('feat: both');
  for (const line of ['+a changed', '+b changed', 'on main']) expect(asked()).toContain(line);

  await git('add', 'a');
  await answered(generate());
  expect(asked()).toContain('+a changed');
  expect(asked()).not.toContain('+b changed');
});
