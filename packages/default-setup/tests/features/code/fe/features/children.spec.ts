// Code surface starts its panel children directly via `@apackdev/state` `starts`, so components read and send
// straight to each child handle and every child ask crosses the surface's system port with full sender identity.
import { afterEach, expect, it, vi } from 'vitest';
import type { RepositoryChange } from '@apackdev/git';
import { startMachine } from '../_support/asks.ts';

vi.mock('#features/code/fe/utils/terminal-pool.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#features/code/fe/utils/terminal-pool.ts')>()),
  terminalPool: { dispose: vi.fn(), syncProcesses: vi.fn(), disposeAll: vi.fn(), setCopyOnSelect: vi.fn(), setViewSettings: vi.fn() },
}));

const codeState = (await import('#features/code/fe/state.ts')).default;

let h: ReturnType<typeof startMachine<any, any>> | undefined;
afterEach(() => {
  h?.stop();
  h = undefined;
});

/** The code surface over `/work`, showing the pull request panel */
const startedOnPullRequests = async () => {
  h = startMachine(codeState, { id: 'default-setup/code' });
  h.send({ type: 'SURFACE_STARTED', ownsAppLayout: true });
  await h.latestAsk('GET_CODE_START').answer({ baseDirectory: '/work', openedDirectory: '/work' });
  h.send({ type: 'SELECT_PANEL', panel: 'pr' });
  return h;
};
const sendTo = (child: string, event: { type: string; [field: string]: unknown }) =>
  (h!.sys.send as (to: unknown, ev: unknown) => void)(h!.childHandle(child), event);
const changedIn = (directory: string, changed: Partial<RepositoryChange>) => ({ type: 'repository.CHANGED', directory, changed });
const panels = () => {
  const { selectedPanel, panelNavHistory } = h!.read().data as { selectedPanel: string; panelNavHistory: { stack: string[] } };
  return { selectedPanel, history: panelNavHistory.stack };
};

it('starts all six panel children natively and routes child asks through the system port', async () => {
  h = startMachine(codeState, { id: 'default-setup/code' });
  h.send({ type: 'SURFACE_STARTED', ownsAppLayout: true });
  await h.latestAsk('GET_CODE_START').answer({ baseDirectory: '/work', openedDirectory: '/work' });

  for (const name of ['explorer', 'terminal', 'search', 'commit', 'pr', 'github'] as const) {
    expect(h.child(name), `child ${name} is running`).toBeDefined();
  }

  const searchHandle = h.childHandle('search');
  (h.sys.send as (to: unknown, ev: unknown) => void)(searchHandle, { type: 'search.START', query: 'needle' });

  expect(h.latestAsk('searchFiles').event).toMatchObject({ folder: '/work', query: 'needle' });
  const search = h.child('search') as { at: string; data: { searchQuery: string } };
  expect(search.at).toBe('searching');
  expect(search.data.searchQuery).toBe('needle');
});

it("shows the commit panel with the branch as it is once a pull request's base is checked out", async () => {
  const h = await startedOnPullRequests();
  sendTo('pr', { type: 'pr.SELECT_PR_BY_NUMBER', number: 7 });
  await h.latestAsk('readDetails').answer({
    pr: { number: 7, baseRefName: 'develop', headRefName: 'feature-7', state: 'OPEN', isDraft: false, updatedAt: 'now' },
    comments: [],
    fetchedAt: Date.now(),
  });
  sendTo('pr', { type: 'pr.CHECKOUT_BASE' });
  expect(h.latestAsk('checkout').event).toMatchObject({ directory: '/work', branch: 'develop' });
  const statusReads = h.asksOf('readStatus').length;

  await h.latestAsk('checkout').answer(undefined);

  expect(panels()).toEqual({ selectedPanel: 'commit', history: ['explorer', 'pr', 'commit'] });
  expect(h.asksOf('readStatus')).toHaveLength(statusReads + 1);
  // It is on screen, so a change made elsewhere is read as it is announced
  await h.latestAsk('readStatus').answer({ files: [], branch: 'develop', commitsAhead: 0, commitsBehind: 0 });
  h.send(changedIn('/work', { status: true }));
  expect(h.asksOf('readStatus')).toHaveLength(statusReads + 2);
});

// A pull request is read from the commits and the branches: a file edited or a stash made asks GitHub nothing
it('has the pull requests read again when the commits or the branches moved, and for nothing else', async () => {
  const h = await startedOnPullRequests();
  const checks = () => h.asksOf('findForBranch').length;
  const before = checks();

  h.send(changedIn('/work', { status: true, diffs: true, stashes: true, worktrees: true }));
  expect(checks()).toBe(before);

  h.send(changedIn('/work', { history: true }));
  expect(checks()).toBe(before + 1);
  h.send(changedIn('/work', { refs: true }));
  expect(checks()).toBe(before + 2);
});

it('has the explorer read its folders again when files came or went', async () => {
  const h = await startedOnPullRequests();
  sendTo('explorer', { type: 'explorer.SHOWN' });
  const reads = () => h.asksOf('listFolder').length;
  const before = reads();

  h.send(changedIn('/work', { status: true }));
  expect(reads()).toBe(before + 1);
});

it('takes no news of the repository of a folder it does not show', async () => {
  const h = await startedOnPullRequests();
  h.send({ type: 'SELECT_PANEL', panel: 'commit' });
  const asked = h.made.length;

  h.send(changedIn('/left/before', { status: true, history: true, refs: true }));

  expect(h.made).toHaveLength(asked);
});

it('opens a file another surface asks for in the explorer, wherever on the disk it is', async () => {
  const h = await startedOnPullRequests();
  h.send({ type: 'explorer.OPEN_FILE', path: '/elsewhere/run.py' });
  expect(h.latestAsk('readFile').event).toMatchObject({ path: '/elsewhere/run.py' });
  expect(panels().selectedPanel).toBe('explorer');
});

it('takes a file opened from a pull request to the explorer, with the pull request a step back', async () => {
  const h = await startedOnPullRequests();
  h.send({ type: 'PR_OPEN_FILE', path: 'packages/app/a.ts', checkoutOf: '/work' });
  // Git names it from the top of the checkout, which may be above the folder that is open
  expect(h.latestAsk('resolvePath').event).toMatchObject({ path: 'packages/app/a.ts', checkoutOf: '/work' });
  expect(panels().selectedPanel).toBe('explorer');
  await h.latestAsk('resolvePath').answer('/packages/app/a.ts');
  expect(h.latestAsk('readFile').event).toMatchObject({ path: '/packages/app/a.ts' });

  h.send({ type: 'NAVIGATE_BACK' });
  expect(panels().selectedPanel).toBe('pr');
});
