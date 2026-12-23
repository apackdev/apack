// What the pull request panel asks, asked as a window asks it, over a real checkout whose
// remote is on GitHub and a stand-in for GitHub on this machine, which the app is pointed at as it is at github.com:
// whether the app's sign-in can work with the repository, a pull request read and opened with it, its branch
// deleted, and what is said when GitHub refuses.
import { afterEach, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { mockService, resetTestData, startApp } from '@apackdev/testing/harness';
import { services } from '#generated/services.ts';
import { createGitHubSignIn } from '#features/pullRequests/be/github.ts';
import { pullRequestNode, startGitHubApiStandIn, type StandInRoutes } from './_support/github-api-stand-in.ts';

const asWindow = { client: 'c-main' };
const dirs: string[] = [];
/** The checkout each case asks about */
let directory = '';
const stops: Array<() => Promise<void>> = [];
let app: Awaited<ReturnType<typeof startApp>> | undefined;
afterEach(async () => {
  await app?.stop();
  app = undefined;
  for (const stop of stops.splice(0)) await stop();
  resetTestData();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) =>
  execFileWhileWorking('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd });

/** The stand-in's address for `owner/name`, as a remote names a repository on github.com */
const onStandIn =
  (path = 'octo/repo.git') =>
  (web: string) =>
    `${web}/${path}`;

/**
 * A checkout on `feature/thing` whose remote is `remote` (given GitHub's address), the folder the Code surface shows,
 * and GitHub's API answering `routes`; `prepare` shapes the checkout before it is shown
 */
async function pullRequestsOf(
  remote: (web: string) => string,
  routes: StandInRoutes,
  { signedIn = true, prepare }: { signedIn?: boolean; prepare?: (directory: string) => Promise<unknown> } = {},
) {
  directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-github-')));
  dirs.push(directory);
  const standIn = await startGitHubApiStandIn(routes);
  stops.push(standIn.close);
  await git(directory, 'init', '--quiet', '--initial-branch=main');
  fs.writeFileSync(path.join(directory, 'a.txt'), 'one\n');
  await git(directory, 'add', '.');
  await git(directory, 'commit', '--quiet', '-m', 'first');
  await git(directory, 'checkout', '--quiet', '-b', 'feature/thing');
  await git(directory, 'remote', 'add', 'origin', remote(standIn.endpoints.web));
  await prepare?.(directory);
  mockService('github', createGitHubSignIn({ endpoints: standIn.endpoints, clientId: 'client-1' }));
  if (signedIn)
    services.secrets.own.set('github', JSON.stringify({ token: 'gho_token', scopes: ['repo', 'workflow'], account: { login: 'octocat' } }));
  app = await startApp({ systems: ['pullRequests', 'sourceControl'] });
  await app.connect();
  await app.send('sourceControl', { type: 'FOLDER_SHOWN', directory });
  await app.settle();
  return { app, requests: standIn.requests, web: standIn.endpoints.web };
}

/** The answer to one ask of a window's, which has to be answered rather than refused */
const answered = async (
  running: NonNullable<typeof app>,
  event: { type: string; [key: string]: unknown },
): Promise<Record<string, any>> => {
  const outcome = await running.ask('pullRequests', { ...event, directory }, asWindow);
  if (!outcome.ok) throw new Error(`${event.type} was refused: ${outcome.failure.message}`);
  return outcome.value as Record<string, any>;
};

/** Why one ask of a window's was refused, which has to be refused */
const refusal = async (running: NonNullable<typeof app>, event: { type: string; [key: string]: unknown }) => {
  const outcome = await running.ask('pullRequests', { ...event, directory }, asWindow);
  if (outcome.ok) throw new Error(`${event.type} was answered, not refused`);
  return outcome.failure;
};

const access = (running: NonNullable<typeof app>) => answered(running, { type: 'checkAccess' });

const repositoryAnswer = { body: { data: { repository: { pullRequests: { totalCount: 1 } } } } };

it('says whether the sign-in can work with the repository: signed out, a remote elsewhere, or yes', async () => {
  const signedOut = await pullRequestsOf(onStandIn(), { graphql: [['pullRequests(first: 0)', repositoryAnswer]] }, { signedIn: false });
  expect(await access(signedOut.app)).toMatchObject({ access: 'signed-out' });
  expect(signedOut.requests, 'GitHub is not asked without a sign-in').toEqual([]);
  await signedOut.app.stop();
  app = undefined;

  const elsewhere = await pullRequestsOf(() => 'https://gitlab.com/octo/repo.git', {});
  expect(await access(elsewhere.app)).toMatchObject({ access: 'not-github' });
  await elsewhere.app.stop();
  app = undefined;

  const ready = await pullRequestsOf((web) => `git@${new URL(web).hostname}:octo/repo.git`, {
    graphql: [['pullRequests(first: 0)', repositoryAnswer]],
  });
  expect(await access(ready.app)).toEqual({ access: 'ok' });
  expect(ready.requests[0]).toMatchObject({ authorization: 'Bearer gho_token', body: { variables: { owner: 'octo', name: 'repo' } } });
});

it("opens a pull request from the checkout's branch, and reads one's details with its comments", async () => {
  const { app: running, requests } = await pullRequestsOf(onStandIn(), {
    rest: { 'POST /repos/octo/repo/pulls': { status: 201, body: { number: 7 } } },
    graphql: [
      ['defaultBranchRef', { body: { data: { repository: { defaultBranchRef: { name: 'main' } } } } }],
      ['pullRequest(', { body: { data: { repository: { pullRequest: pullRequestNode() } } } }],
    ],
  });

  const created = await answered(running, { type: 'create', title: 'Add the thing', body: 'It adds the thing.' });
  expect(created).toMatchObject({ number: 7, headRefName: 'feature/thing' });
  expect(requests.find((request) => request.path === '/repos/octo/repo/pulls')?.body).toMatchObject({
    head: 'feature/thing',
    base: 'main',
  });

  const details = await answered(running, { type: 'readDetails', number: 7 });
  expect(details).toMatchObject({
    pr: { number: 7, mergeable: 'MERGEABLE' },
    comments: [{ body: 'Looks good', author: { login: 'hubot' } }],
  });
});

it('says why the pull requests could not be read, rather than that there are none', async () => {
  const signedOut = await pullRequestsOf(onStandIn(), {}, { signedIn: false });
  expect(await refusal(signedOut.app, { type: 'list', state: 'open' })).toMatchObject({ reason: 'signed-out' });
  expect(await refusal(signedOut.app, { type: 'findForBranch' })).toMatchObject({ reason: 'signed-out' });
  await signedOut.app.stop();
  app = undefined;

  const refused = await pullRequestsOf(onStandIn(), { graphql: [['pullRequests(', { status: 502, body: { message: 'Server Error' } }]] });
  expect(await refusal(refused.app, { type: 'list', state: 'open' })).toMatchObject({
    reason: 'failed',
    message: expect.stringContaining('Server Error'),
  });
  expect(await refusal(refused.app, { type: 'findForBranch' })).toMatchObject({ reason: 'failed' });
});

it('opens no pull request from a detached HEAD, and opens one from a branch under the name it has on the remote', async () => {
  const created = { status: 201, body: { number: 7 } };
  const settled = { body: { data: { repository: { pullRequest: pullRequestNode() } } } };
  const detached = await pullRequestsOf(
    onStandIn(),
    { rest: { 'POST /repos/octo/repo/pulls': created } },
    { prepare: (directory) => git(directory, 'checkout', '--quiet', '--detach') },
  );
  expect(await refusal(detached.app, { type: 'create', title: 'Add the thing', body: '' })).toMatchObject({
    message: expect.stringContaining('detached HEAD'),
  });
  expect(await answered(detached.app, { type: 'findForBranch' })).toBeNull();
  expect(detached.requests, 'GitHub is asked nothing of a branch named HEAD').toEqual([]);
  await detached.app.stop();
  app = undefined;

  // The local branch `thing` follows `feature/thing` on the remote, which is the head GitHub knows
  const renamed = await pullRequestsOf(
    onStandIn(),
    {
      rest: { 'POST /repos/octo/repo/pulls': created },
      graphql: [
        ['defaultBranchRef', { body: { data: { repository: { defaultBranchRef: { name: 'main' } } } } }],
        ['pullRequest(', settled],
      ],
    },
    {
      prepare: async (directory) => {
        await git(directory, 'branch', '--quiet', '-m', 'thing');
        await git(directory, 'update-ref', 'refs/remotes/origin/feature/thing', 'HEAD');
        await git(directory, 'branch', '--quiet', '--set-upstream-to=origin/feature/thing');
      },
    },
  );
  await answered(renamed.app, { type: 'create', title: 'Add the thing', body: '' });
  expect(renamed.requests.find((request) => request.path === '/repos/octo/repo/pulls')?.body).toMatchObject({ head: 'feature/thing' });
});

it('carries the description and each comment as written beside them as shown, with their images loadable', async () => {
  const asset = '/user-attachments/assets/0f1e2d3c-aaaa-bbbb-cccc-1234567890ab';
  let web = '';
  const written = () => `![shot](${web}${asset})`;
  const node = () =>
    pullRequestNode({
      body: written(),
      comments: {
        nodes: [
          { id: 'IC_1', body: written(), author: { login: 'hubot' }, createdAt: '', url: 'u#issuecomment-1', viewerDidAuthor: false },
        ],
      },
    });
  const running = await pullRequestsOf(onStandIn(), {
    rest: { [`HEAD ${asset}`]: { status: 302, headers: { Location: 'https://objects.example/signed' } } },
    graphql: [['pullRequest(', () => ({ body: { data: { repository: { pullRequest: node() } } } })]],
  });
  web = running.web;
  const shown = '![shot](https://objects.example/signed)';

  const details = await answered(running.app, { type: 'readDetails', number: 7 });
  expect(details.pr).toMatchObject({ body: shown, rawBody: written() });
  expect(details.comments[0]).toMatchObject({ body: shown, rawBody: written() });
  expect((await answered(running.app, { type: 'readComments', number: 7 }))[0]).toMatchObject({
    body: shown,
    rawBody: written(),
  });
});

it("deletes a pull request's branch through GitHub only where it is this repository's and no other open pull request is from it", async () => {
  const ours = { name: 'repo', owner: { login: 'octo' } };
  let head: Record<string, unknown> = { headRefName: 'feature/thing', headRepository: { name: 'repo', owner: { login: 'someone' } } };
  let others = [{ number: 9, headRepository: ours }];
  const { app: running, requests } = await pullRequestsOf(onStandIn(), {
    // Deleted already, on merge: GitHub says the reference does not exist
    rest: { 'DELETE /repos/octo/repo/git/refs/heads/feature/thing': { status: 422, body: { message: 'Reference does not exist' } } },
    graphql: [
      [
        'states: OPEN',
        () => ({ body: { data: { repository: { pullRequests: { nodes: [{ number: 7, headRepository: ours }, ...others] } } } } }),
      ],
      ['pullRequest(', () => ({ body: { data: { repository: { pullRequest: { id: 'PR_7', ...head } } } } })],
    ],
  });
  const deletes = () => requests.filter((request) => request.method === 'DELETE');

  expect(await refusal(running, { type: 'deleteBranch', number: 7 })).toMatchObject({ message: expect.stringContaining('fork') });
  head = { headRefName: 'feature/thing', headRepository: ours };
  expect(await refusal(running, { type: 'deleteBranch', number: 7 })).toMatchObject({ message: expect.stringContaining('#9') });
  expect(deletes()).toEqual([]);

  others = [];
  await answered(running, { type: 'deleteBranch', number: 7 });
  expect(deletes().map((request) => request.path)).toEqual(['/repos/octo/repo/git/refs/heads/feature/thing']);
});

// The system's credential store may put its question to the person each time it is asked, and git runs every few seconds
it('asks once for a sign-in that cannot be read, for every git run and GitHub ask, and again once the secrets change', async () => {
  const kept = new Map<string, string>();
  let reads = 0;
  let isReadable = false;
  const own = {
    get: (name: string) => {
      reads++;
      if (!isReadable) throw new Error('cannot be read on this machine');
      return kept.get(name);
    },
    set: (name: string, value: string) => {
      kept.set(name, value);
    },
    delete: (name: string) => {
      kept.delete(name);
    },
  };
  // The host's secrets, as the pack is bound to them and as a test reads them
  mockService('secrets', { own, forPack: () => ({ own }) });
  const { app: running } = await pullRequestsOf(onStandIn(), { graphql: [['pullRequests(first: 0)', repositoryAnswer]] });

  for (let i = 0; i < 3; i++) expect(await access(running)).toMatchObject({ access: 'signed-out' });
  expect(await running.ask('sourceControl', { type: 'readStatus', directory }, asWindow)).toMatchObject({ ok: true });
  expect(reads).toBe(1);

  isReadable = true;
  await running.send('pullRequests', { type: 'SECRETS_CHANGED' });
  expect(await access(running)).toEqual({ access: 'ok' });
});

it("works from a fork on its parent's pull requests: listed and opened there, the branch's own found by the fork's head", async () => {
  const fork = { name: 'repo', owner: { login: 'someone' } };
  const {
    app: running,
    requests,
    web,
  } = await pullRequestsOf(onStandIn('someone/repo.git'), {
    rest: { 'POST /repos/octo/repo/pulls': { status: 201, body: { number: 7 } } },
    graphql: [
      [
        'isFork',
        (request) => ({
          body: {
            data: {
              repository:
                request.body.variables.owner === 'someone'
                  ? { isFork: true, parent: { name: 'repo', owner: { login: 'octo' } } }
                  : { isFork: false, parent: null },
            },
          },
        }),
      ],
      ['defaultBranchRef', { body: { data: { repository: { defaultBranchRef: { name: 'main' } } } } }],
      [
        'headRefName: $branch',
        {
          body: {
            data: {
              repository: {
                pullRequests: {
                  nodes: [pullRequestNode({ number: 4 }), pullRequestNode({ number: 6, isCrossRepository: true, headRepository: fork })],
                },
              },
            },
          },
        },
      ],
      [
        'pullRequests(states:',
        {
          body: {
            data: {
              repository: {
                pullRequests: {
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: [pullRequestNode({ number: 6, isCrossRepository: true, headRepository: fork })],
                },
              },
            },
          },
        },
      ],
      [
        'pullRequest(',
        { body: { data: { repository: { pullRequest: pullRequestNode({ number: 7, isCrossRepository: true, headRepository: fork }) } } } },
      ],
    ],
  });
  await git(directory, 'remote', 'add', 'upstream', `${web}/OCTO/repo.git`);

  const listed = await answered(running, { type: 'list', state: 'open' });
  expect(listed).toMatchObject({ prs: [{ number: 6, headInRemote: true }], next: null });
  expect(requests.find((request) => String(request.body?.query).includes('pullRequests(states:'))?.body.variables).toMatchObject({
    owner: 'octo',
    name: 'repo',
  });

  expect(await answered(running, { type: 'findForBranch' }), "the parent's own branch of the name is not the fork's").toMatchObject({
    number: 6,
  });

  await answered(running, { type: 'create', title: 'Add the thing', body: '' });
  expect(requests.find((request) => request.path === '/repos/octo/repo/pulls')?.body).toMatchObject({
    head: 'someone:feature/thing',
    base: 'main',
  });

  // A pull request's changes are fetched from the remote naming the parent, in whatever case it names it. The
  // stand-in is no git server, so the fetch fails, and git says where it went
  const diff = { type: 'readBranchDiff', baseBranch: 'main', headBranch: 'other', prNumber: 6 };
  expect(await refusal(running, diff)).toMatchObject({ message: expect.stringContaining('/OCTO/repo.git') });
  // and without one, they are not read from the fork's copy of its base, which may be behind
  await git(directory, 'remote', 'remove', 'upstream');
  expect(await refusal(running, diff)).toMatchObject({ message: expect.stringContaining(`git remote add upstream ${web}/octo/repo.git`) });
});

it('asks what a repository is a fork of once while its checkout is shown, again where asking failed, and again under another sign-in', async () => {
  let isDown = true;
  const { app: running, requests } = await pullRequestsOf(onStandIn('someone/repo.git'), {
    graphql: [
      [
        'isFork',
        () =>
          isDown
            ? { status: 502, body: { message: 'Server Error' } }
            : { body: { data: { repository: { isFork: true, parent: { name: 'repo', owner: { login: 'octo' } } } } } },
      ],
      ['pullRequests(first: 0)', repositoryAnswer],
    ],
  });
  const asked = () => requests.filter(({ body }) => String(body?.query).includes('isFork')).length;

  expect(await access(running)).toMatchObject({ access: 'failed' });
  isDown = false;
  for (let i = 0; i < 2; i++) expect(await access(running)).toEqual({ access: 'ok' });
  expect(asked(), 'the ask that failed, and one that did not').toBe(2);

  services.secrets.own.set('github', JSON.stringify({ token: 'gho_other', scopes: ['repo'], account: { login: 'hubot' } }));
  for (let i = 0; i < 2; i++) expect(await access(running)).toEqual({ access: 'ok' });
  expect(asked(), 'another account may be told something else').toBe(3);
});

/**
 * An ssh for git that serves `bare` from this machine whatever host it is asked for, so a remote whose address names
 * the stand-in for GitHub (`git@127.0.0.1:octo/repo.git`) is a repository git can fetch
 */
function sshServing(bare: string): string {
  const script = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fake-ssh-')), 'ssh.sh');
  dirs.push(path.dirname(script));
  fs.writeFileSync(
    script,
    '#!/bin/sh\nbare="$1"; shift\nfor last; do :; done\ncase "$last" in\n  *git-upload-pack*) exec git upload-pack "$bare" ;;\n  *) echo "not served: $last" >&2; exit 1 ;;\nesac\n',
  );
  return `sh '${script}' '${bare}'`;
}

it.skipIf(process.platform === 'win32')(
  "checks out a pull request's branch: its own from the remote, a fork's as pr/<n>, moved forward when it moves",
  async () => {
    const ours = { name: 'repo', owner: { login: 'octo' } };
    const fork = { name: 'repo', owner: { login: 'someone' } };
    const heads: Record<number, Record<string, unknown>> = {
      8: { headRefName: 'topic', headRepository: ours },
      9: { headRefName: 'topic', headRepository: fork },
    };
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pr-checkout-')));
    dirs.push(root);
    const bare = path.join(root, 'remote.git');
    const author = path.join(root, 'author');
    /** Commits `file` in the author's clone and pushes it to `ref` of the remote */
    const proposes = async (file: string, ref: string) => {
      await git(author, 'checkout', '--quiet', '--detach');
      fs.writeFileSync(path.join(author, file), `${file}\n`);
      await git(author, 'add', '.');
      await git(author, 'commit', '--quiet', '-m', file);
      await git(author, 'push', '--quiet', '--force', 'origin', `HEAD:${ref}`);
    };
    const previous = process.env.GIT_SSH_COMMAND;
    process.env.GIT_SSH_COMMAND = sshServing(bare);
    stops.push(async () => {
      if (previous === undefined) delete process.env.GIT_SSH_COMMAND;
      else process.env.GIT_SSH_COMMAND = previous;
    });

    const { app: running } = await pullRequestsOf(
      (web) => `git@${new URL(web).hostname}:octo/repo.git`,
      {
        graphql: [
          [
            'pullRequest(',
            (request) => ({
              body: { data: { repository: { pullRequest: { id: 'PR', ...heads[request.body.variables.number as number] } } } },
            }),
          ],
        ],
      },
      {
        prepare: async (directory) => {
          await git(root, 'clone', '--quiet', '--bare', directory, bare);
          await git(root, 'clone', '--quiet', bare, author);
          await proposes('ours.txt', 'refs/heads/topic');
          await proposes('theirs.txt', 'refs/pull/9/head');
          await git(directory, 'checkout', '--quiet', 'main');
        },
      },
    );
    const branch = async () => (await git(directory, 'symbolic-ref', '--short', 'HEAD')).stdout.trim();
    const follows = (name: string) =>
      git(directory, 'rev-parse', '--abbrev-ref', `${name}@{upstream}`).then(
        ({ stdout }) => stdout.trim(),
        () => null,
      );

    expect(await answered(running, { type: 'checkout', number: 8 })).toEqual({ branch: 'topic', checkout: 'created' });
    expect(await branch()).toBe('topic');
    expect(await follows('topic')).toBe('origin/topic');
    expect(fs.existsSync(path.join(directory, 'ours.txt'))).toBe(true);

    expect(await answered(running, { type: 'checkout', number: 9 })).toEqual({ branch: 'pr/9', checkout: 'created' });
    expect(await branch()).toBe('pr/9');
    expect(await follows('pr/9'), "a fork's branch follows nothing here").toBeNull();
    expect(fs.existsSync(path.join(directory, 'theirs.txt'))).toBe(true);

    await proposes('more.txt', 'refs/pull/9/head');
    await git(directory, 'checkout', '--quiet', 'main');
    expect((await answered(running, { type: 'checkout', number: 9 })).checkout).toBe('fast-forwarded');
    expect(fs.existsSync(path.join(directory, 'more.txt'))).toBe(true);
  },
);

it('stamps PRDetails.fetchedAt after fetchPRDetailsSettled completes rather than at ask entry', async () => {
  let fakeNow = 10_000;
  const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => fakeNow);
  try {
    const { app: running } = await pullRequestsOf(onStandIn(), {
      graphql: [
        [
          'pullRequest(',
          () => {
            fakeNow = 25_000;
            return { body: { data: { repository: { pullRequest: pullRequestNode({ number: 12 }) } } } };
          },
        ],
      ],
    });
    const details = (await answered(running, { type: 'readDetails', number: 12 })) as { fetchedAt: number };
    expect(details.fetchedAt).toBe(25_000);
  } finally {
    nowSpy.mockRestore();
  }
});
