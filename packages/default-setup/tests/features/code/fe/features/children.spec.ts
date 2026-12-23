// Code surface starts its panel children directly via `@apackdev/state` `starts`, so components read and send
// straight to each child handle and every child ask crosses the surface's system port with full sender identity.
import { afterEach, expect, it, vi } from 'vitest';
import { startMachine } from '../_support/asks.ts';

vi.mock('#features/code/fe/utils/terminal-pool.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#features/code/fe/utils/terminal-pool.ts')>()),
  terminalPool: { dispose: vi.fn(), syncProcesses: vi.fn(), disposeAll: vi.fn(), setCopyOnSelect: vi.fn(), setViewSettings: vi.fn() },
}));
vi.mock('#features/code/fe/utils/terminal-events.ts', () => ({
  terminalEventBus: { emit: vi.fn(), clearOutput: vi.fn(), prunePersistedOutputs: vi.fn() },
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
  await h.latestAsk('GET_CODE_START').answer({ baseDirectory: '/work' });
  h.send({ type: 'SELECT_PANEL', panel: 'pr' });
  return h;
};
const sendTo = (child: string, event: { type: string; [field: string]: unknown }) =>
  (h!.sys.send as (to: unknown, ev: unknown) => void)(h!.childHandle(child), event);
const panels = () => {
  const { selectedPanel, panelNavHistory } = h!.read().data as { selectedPanel: string; panelNavHistory: { stack: string[] } };
  return { selectedPanel, history: panelNavHistory.stack };
};

it('starts all eight panel children natively and routes child asks through the system port', async () => {
  h = startMachine(codeState, { id: 'default-setup/code' });
  h.send({ type: 'SURFACE_STARTED', ownsAppLayout: true });
  await h.latestAsk('GET_CODE_START').answer({ baseDirectory: '/work' });

  for (const name of ['explorer', 'terminal', 'search', 'commit', 'pr', 'codeActions', 'codePrompts', 'github'] as const) {
    expect(h.child(name), `child ${name} is running`).toBeDefined();
  }

  const searchHandle = h.childHandle('search');
  (h.sys.send as (to: unknown, ev: unknown) => void)(searchHandle, { type: 'search.START', query: 'needle' });

  expect(h.latestAsk('search.SEARCH_FILES').event).toMatchObject({
    type: 'search.SEARCH_FILES',
    path: '/work',
    query: 'needle',
  });
  const search = h.child('search') as { at: string; data: { searchQuery: string } };
  expect(search.at).toBe('searching');
  expect(search.data.searchQuery).toBe('needle');
});

it("shows the commit panel with the branch as it is once a pull request's base is checked out", async () => {
  const h = await startedOnPullRequests();
  sendTo('pr', { type: 'pr.SELECT_PR_BY_NUMBER', number: 7 });
  await h.latestAsk('pr.SELECT_PR').answer({
    pr: { number: 7, baseRefName: 'develop', headRefName: 'feature-7', state: 'OPEN', isDraft: false, updatedAt: 'now' },
    comments: [],
    fetchedAt: Date.now(),
  });
  sendTo('pr', { type: 'pr.CHECKOUT_BASE' });
  expect(h.latestAsk('commit.CHECKOUT_BRANCH').event).toMatchObject({ branchName: 'develop' });
  const statusReads = h.asksOf('commit.GET_GIT_STATUS').length;

  await h.latestAsk('commit.CHECKOUT_BRANCH').answer({ branch: 'develop' });

  expect(panels()).toEqual({ selectedPanel: 'commit', history: ['explorer', 'pr', 'commit'] });
  expect(h.asksOf('commit.GET_GIT_STATUS')).toHaveLength(statusReads + 1);
  // It is on screen, so a change made elsewhere is read as it is announced
  await h.latestAsk('commit.GET_GIT_STATUS').answer({ files: [], branch: 'develop', commitsAhead: 0, commitsBehind: 0 });
  h.send({ type: 'commit.REPOSITORY_CHANGED', changed: { status: true } });
  expect(h.asksOf('commit.GET_GIT_STATUS')).toHaveLength(statusReads + 2);
});

it('takes a file opened from a pull request to the explorer, with the pull request a step back', async () => {
  const h = await startedOnPullRequests();
  h.send({ type: 'PR_OPEN_FILE', path: 'packages/app/a.ts', checkoutOf: '/work' });
  expect(h.latestAsk('explorer.READ_FILE').event).toMatchObject({ path: 'packages/app/a.ts', checkoutOf: '/work' });
  expect(panels().selectedPanel).toBe('explorer');

  h.send({ type: 'NAVIGATE_BACK' });
  expect(panels().selectedPanel).toBe('pr');
});
