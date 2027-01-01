// `/pr2md` in a thread that works in a checkout, whose remote is on a stand-in for GitHub on this machine.
import { beforeEach, expect, it, onTestFinished } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { choose } from '#features/agents/be/agents.ts';
import { changeSession, findSession } from '#features/agents/be/repository.ts';
import { slash } from '#features/agents/be/slash.ts';
import { listArtifacts, readArtifact } from '#features/threads/be/artifacts.ts';
import { threadCommands, threadQueries } from '#features/threads/be/repository/index.ts';
import { transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { ownSecrets } from '#generated/settings.ts';
import { signInWith } from '../../pullRequests/be/_support/github-sign-in.ts';
import { pullRequestNode, startGitHubApiStandIn, type RecordedRequest } from '../../pullRequests/be/_support/github-api-stand-in.ts';
import { agentsAtWork } from './_support/agents-at-work.ts';
import { AGENTS, chatWith, scope, type Chat } from './_support/chats.ts';
import { folderAt } from './_support/repository-folder.ts';

const work = agentsAtWork();
let requests: RecordedRequest[];
/** The pull requests of the branch that is checked out */
let ofBranch: unknown[];

const said = (login: string, body: string, createdAt: string, more: object = {}) => ({
  id: body,
  databaseId: 1,
  body,
  author: { login },
  createdAt,
  viewerDidAuthor: false,
  ...more,
});
const REVIEW = {
  id: 'T1',
  isResolved: false,
  isOutdated: false,
  path: 'tides.ts',
  startLine: 3,
  line: 4,
  comments: {
    pageInfo: { hasPreviousPage: false },
    nodes: [
      said('hubot', 'Is this the high water?', '2026-11-13T12:30:00Z', { diffHunk: '@@ -1 +3,2 @@\n+const high = 4;' }),
      said('octocat', 'It is.\n\nSee the table.', '2026-11-14T08:00:00Z'),
    ],
  },
};
const IT = pullRequestNode();

beforeEach(async () => {
  ofBranch = [IT];
  const answer = (repository: () => unknown) => () => ({ body: { data: { repository: repository() } } });
  const standIn = await startGitHubApiStandIn({
    graphql: [
      ['pullRequests(headRefName', answer(() => ({ pullRequests: { nodes: ofBranch } }))],
      [
        'reviewThreads(',
        answer(() => ({ pullRequest: { id: IT.id, reviewThreads: { pageInfo: { hasPreviousPage: false }, nodes: [REVIEW] } } })),
      ],
      ['pullRequest(', answer(() => ({ pullRequest: IT }))],
    ],
  });
  onTestFinished(standIn.close);
  ({ requests } = standIn);
  signInWith({ endpoints: standIn.endpoints, clientId: 'client-1' });
  ownSecrets.set('github', JSON.stringify({ token: 'gho_token', scopes: ['repo'], account: { login: 'octocat' } }));
  const { git } = folderAt(work.folder);
  await git('init', '--quiet', '--initial-branch=feature/thing');
  await git('commit', '--quiet', '--allow-empty', '-m', 'first');
  await git('remote', 'add', 'origin', `${standIn.endpoints.web}/octo/repo.git`);
});

/** Types the command, in a new thread if there is none yet. Answers what is said of it, and what is with the thread then */
async function pr2md(text = '', { thread }: Pick<Chat, 'thread'> = chatWith(work, AGENTS[0].provider)) {
  slash({ threadId: thread, name: 'pr2md', text }, scope);
  const answer = await settles(() => {
    const last = threadQueries.messages(thread).at(-1)!;
    if (last.sender === 'user' || last.text.endsWith('…')) throw new Error(`Nothing came of it yet: ${last.text}`);
    return last.text;
  });
  return { answer, kept: listArtifacts(thread).map(({ id }) => readArtifact(id as IdOf)!) };
}

it('keeps the pull request of the branch with the thread, with all that was said of it', async () => {
  const { answer, kept } = await pr2md();
  expect(answer).toBe("Saved **PR #7: Add the thing** to this thread's artifacts.");
  expect(kept).toMatchObject([{ type: 'markdown', title: 'PR #7: Add the thing' }]);
  expect(kept[0].content).toBe(
    `# PR #7: Add the thing
**Branch:** feature/thing → main | **Author:** @octocat | **Status:** Open
**URL:** https://github.com/octo/repo/pull/7

## Description
It adds the thing.

## Comments (1)
### @hubot — 2026-11-13
Looks good

## Review comments (1)
### tides.ts:3-4 (unresolved)

\`\`\`diff
@@ -1 +3,2 @@
+const high = 4;
\`\`\`

**@hubot — 2026-11-13**
Is this the high water?

> **@octocat — 2026-11-14**
> It is.
>${' '}
> See the table.
`,
  );
});

it('keeps that of the folder that the thread works in by then, whichever agent it is asked with', async () => {
  const { id: thread } = transact(() => threadCommands.create({ topic: 'From the board', instructions: '' }));
  for (const { provider } of AGENTS) choose({ threadId: thread, agent: provider.id, mode: 'ask' }, scope);
  expect((await pr2md('', { thread })).answer).toMatch(/^⚠️|no folder/);
  transact(() => changeSession(findSession(thread, AGENTS[0].provider.id)!.id, { cwd: work.folder }));
  expect((await pr2md('', { thread })).answer).toBe("Saved **PR #7: Add the thing** to this thread's artifacts.");
});

it('takes one by its number, and one of another repository by its address', async () => {
  await pr2md('12');
  expect(requests.map(({ body }) => body.variables)).toContainEqual(expect.objectContaining({ owner: 'octo', name: 'repo', number: 12 }));
  await pr2md('https://github.com/harbour/tides/pull/3/files');
  expect(requests.at(-1)!.body.variables).toMatchObject({ owner: 'harbour', name: 'tides', number: 3 });
  expect((await pr2md('the last one')).answer).toMatch(/^Usage: `\/pr2md .+`$/);
});

it('says that the branch has none, and why it could not be read', async () => {
  ofBranch = [];
  expect(await pr2md()).toEqual({ answer: 'The branch `feature/thing` has no pull request.', kept: [] });
  ownSecrets.delete('github');
  expect((await pr2md()).answer).toMatch(/^⚠️ \/pr2md: Sign in to GitHub/);
});
