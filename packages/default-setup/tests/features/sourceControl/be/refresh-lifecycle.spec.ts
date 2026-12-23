// When source control checks the repository the Code surface shows, and what every window is told of it. The
// repository is stood in for at the methods a check and a write use, so each case says what git answers and when it
// does; that a check answers what changed is the engine's own spec.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GitWatcherService, type RepositoryChange } from '@apackdev/git';
import { manualClock, resetTestData, startApp } from '@apackdev/testing/harness';
import { AppGitRepository } from '#features/sourceControl/be/app-git-repository.ts';

const NOTHING: RepositoryChange = { status: false, diffs: false, history: false, stashes: false, refs: false, worktrees: false };
const directory = '/repo';
const asWindow = { client: 'c-main' };

type Check = AppGitRepository['refreshSnapshot'];
let refreshSnapshot: ReturnType<typeof vi.fn<Check>>;
/** What the watcher of each folder that is shown reports with, the last shown last */
let watchers: ((paths: string[]) => void)[] = [];
let app: Awaited<ReturnType<typeof startApp>> | undefined;

beforeEach(() => {
  watchers = [];
  refreshSnapshot = vi.fn<Check>(async () => NOTHING);
  vi.spyOn(AppGitRepository.prototype, 'refreshSnapshot').mockImplementation(function (this: AppGitRepository, ...asked) {
    return refreshSnapshot.apply(this, asked);
  });
  vi.spyOn(AppGitRepository.prototype, 'isGitRepository').mockResolvedValue(false);
  vi.spyOn(AppGitRepository.prototype, 'fetchIfDue').mockResolvedValue(false);
  vi.spyOn(GitWatcherService.prototype, 'startWatching').mockResolvedValue();
  vi.spyOn(GitWatcherService.prototype, 'stopWatching').mockResolvedValue();
  vi.spyOn(GitWatcherService.prototype, 'check').mockResolvedValue();
  vi.spyOn(GitWatcherService.prototype, 'setChangeCallback').mockImplementation((callback) => {
    watchers.push(callback);
  });
});
afterEach(async () => {
  await app?.stop();
  app = undefined;
  resetTestData();
  vi.restoreAllMocks();
});

/** Source control over `/repo`, with what a case does to it and what the windows have heard */
async function sourceControl() {
  const clock = manualClock();
  const running = await startApp({ systems: ['sourceControl'], clock });
  app = running;
  await running.connect();
  await running.send('sourceControl', { type: 'FOLDER_SHOWN', directory });
  const announced = () =>
    running
      .emitted('code')
      .filter((event) => event.type === 'repository.CHANGED')
      .map((event) => event.changed as RepositoryChange);
  return {
    app: running,
    clock,
    announced,
    /** A file event: something changed on disk, which the repository has noted */
    hint: async () => {
      watchers.at(-1)!(['a.txt']);
      await running.settle();
    },
    /** A terminal's command or an agent's turn ended, or a window gained focus */
    reconcile: (byWindow = false) => running.send('sourceControl', { type: 'CHECK', byWindow }),
    /** A write was made here, which is announced once the writes that arrive with it have */
    written: async () => {
      await running.send('sourceControl', { type: 'WRITTEN', directory });
      await clock.run(150);
      await running.settle();
    },
    /** A window shows the repository, and asks for its status as one does that is told it changed */
    windowAsks: async () => {
      await running.ask('sourceControl', { type: 'readStatus', directory }, asWindow);
      await running.settle();
    },
  };
}

// Each window asks again for its status and history on the one announcement
it('announces writes that arrive together once, when no more have arrived for a while', async () => {
  const { app, clock, announced } = await sourceControl();
  for (let i = 0; i < 3; i++) await app.send('sourceControl', { type: 'WRITTEN', directory });

  await clock.run(149);
  expect(announced()).toEqual([]);
  await clock.run(1);
  await app.settle();
  expect(announced()).toHaveLength(1);
});

it('announces nothing once it is stopped, and leaves nothing waiting to be', async () => {
  const { app, clock, announced } = await sourceControl();
  await app.send('sourceControl', { type: 'WRITTEN', directory });

  app.stop();
  expect(clock.pending).toBe(0);
  await clock.run(150);

  expect(announced()).toEqual([]);
});

// GitHub moved the remote under the repository: a pull request was merged there, or its branch deleted
it('fetches the repository shown when told its remote changed, and shows the windows the repository whether or not git could', async () => {
  const fetch = vi.spyOn(AppGitRepository.prototype, 'fetch').mockResolvedValue({ success: true });
  const { app, clock, announced } = await sourceControl();

  await app.send('sourceControl', { type: 'FETCH', directory: '/another' });
  expect(fetch, 'a folder that is not shown is not fetched').not.toHaveBeenCalled();

  for (const [times, answer] of [{ success: true }, { success: false, error: 'offline' }].entries()) {
    fetch.mockResolvedValueOnce(answer);
    await app.send('sourceControl', { type: 'FETCH', directory });
    await app.settle();
    await clock.run(150);
    await app.settle();
    expect(fetch).toHaveBeenCalledTimes(times + 1);
    expect(announced()).toHaveLength(times + 1);
  }
});

it('ends that fetch once another folder is shown, or it stops, and announces nothing of it', async () => {
  const fetches: Array<{ signal: AbortSignal; ends(): void }> = [];
  vi.spyOn(AppGitRepository.prototype, 'fetch').mockImplementation(
    (signal) => new Promise((resolve) => fetches.push({ signal: signal!, ends: () => resolve({ success: true }) })),
  );
  const { app, clock, announced } = await sourceControl();

  await app.send('sourceControl', { type: 'FETCH', directory });
  await app.send('sourceControl', { type: 'FOLDER_SHOWN', directory: '/another' });
  expect(fetches.map(({ signal }) => signal.aborted)).toEqual([true]);
  fetches[0]!.ends();
  await app.settle();
  await clock.run(150);

  await app.send('sourceControl', { type: 'FETCH', directory: '/another' });
  app.stop();
  expect(fetches.map(({ signal }) => signal.aborted)).toEqual([true, true]);
  fetches[1]!.ends();
  await clock.run(150);
  expect(announced()).toEqual([]);
});

// A write here changes the repository every window shows, so it is the same news as the watcher's, and no window is
// sent a listing it did not ask for
it('announces a write as the repository changing, and lists nothing itself', async () => {
  const stashDrop = vi.spyOn(AppGitRepository.prototype, 'stashDrop').mockResolvedValue(undefined as never);
  vi.spyOn(AppGitRepository.prototype, 'undoables').mockResolvedValue([]);
  const { app, clock } = await sourceControl();

  await app.ask('sourceControl', { type: 'dropStash', directory, index: 0 }, asWindow);
  await clock.run(150);
  await app.settle();

  expect(stashDrop).toHaveBeenCalledWith(0);
  expect(app.emitted('code')).toEqual([{ type: 'repository.CHANGED', directory, changed: { ...NOTHING, status: true } }]);
});

// Every window lists the tags there are, and what a push of one changes is at the remote
it('announces a tag made or deleted here, and nothing for one that is pushed', async () => {
  for (const method of ['createTag', 'deleteTag', 'pushTag'] as const) {
    vi.spyOn(AppGitRepository.prototype, method).mockResolvedValue(undefined);
  }
  const { app, clock, announced } = await sourceControl();
  const announcedAfter = async (type: string) => {
    const before = announced().length;
    await app.ask('sourceControl', { type, directory, name: 'v1' }, asWindow);
    await clock.run(150);
    await app.settle();
    return announced().length - before;
  };

  expect(await announcedAfter('createTag')).toBe(1);
  expect(await announcedAfter('deleteTag')).toBe(1);
  expect(await announcedAfter('pushTag')).toBe(0);
});

// A file event or a reconcile is a hint: git says which parts of the repository changed, and only those are news
it('announces a hint as the parts git says changed, one check at a time, and nothing when none did', async () => {
  let release: (changed: RepositoryChange) => void = () => {};
  refreshSnapshot.mockImplementation(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  const { app, announced, hint } = await sourceControl();

  await hint();
  for (let i = 0; i < 3; i++) await hint();
  expect(refreshSnapshot).toHaveBeenCalledTimes(1);
  release(NOTHING);
  await app.settle();
  expect(announced()).toEqual([]);

  // The hints that arrived during the first check are one more
  expect(refreshSnapshot).toHaveBeenCalledTimes(2);
  release({ ...NOTHING, status: true });
  await app.settle();
  expect(announced()).toEqual([{ ...NOTHING, status: true }]);
  expect(refreshSnapshot).toHaveBeenCalledTimes(2);
});

/** What each check `make` leads to reads: what was noted, or everything, and whether git's index may be written at it */
async function checksOf(make: () => Promise<unknown>) {
  refreshSnapshot.mockClear();
  await make();
  return refreshSnapshot.mock.calls.map(([reads, options]) => `${reads}${options?.refreshIndex ? ', may write the index' : ''}`);
}

// A watcher notes with the repository what it saw change, so the check its event starts reads that. A reconcile is
// asked for because something may have changed that no event reported, and a write is made by this app with no event at
// all: each of those reads everything
it('reads what was noted for a hint, and everything for a reconcile and for a write', async () => {
  const { hint, reconcile, written } = await sourceControl();

  expect(await checksOf(hint)).toEqual(['noted']);
  expect(await checksOf(() => reconcile(true))).toEqual(['everything']);
  expect(await checksOf(written)).toEqual(['everything']);
});

// A fetch made behind a reconcile announces what it brought by having the repository checked again. One that stopped
// fetching, the remote having asked for a sign-in, has it checked too: that is something a window shows
it('has the repository checked again when a fetch behind a reconcile stops fetching, and not when nothing came of it', async () => {
  let suspended = false;
  vi.spyOn(AppGitRepository.prototype, 'isAutoFetchSuspended', 'get').mockImplementation(() => suspended);
  const { reconcile } = await sourceControl();

  expect(await checksOf(() => reconcile(true)), 'the fetch brought nothing and goes on').toEqual(['everything']);

  vi.mocked(AppGitRepository.prototype.fetchIfDue).mockImplementation(async () => {
    suspended = true;
    return false;
  });
  expect(await checksOf(() => reconcile(true)), 'the fetch stopped fetching').toEqual(['everything', 'noted']);
});

// The window that made a write is waiting to show it, so its status is news whatever git says of the rest. The log, the
// stashes and the worktrees are asked for again only when the write moved them: staging a file does not. The check it
// runs first is also what keeps the file event the write causes from being news a second time
it('announces a write as its status changing and whatever else git says did, after checking the repository once', async () => {
  const { announced, written } = await sourceControl();

  await written();
  expect(refreshSnapshot).toHaveBeenCalledTimes(1);

  refreshSnapshot.mockResolvedValue({ ...NOTHING, stashes: true });
  await written();
  expect(announced()).toEqual([
    { ...NOTHING, status: true },
    { ...NOTHING, status: true, stashes: true },
  ]);
});

// Every window showing the repository asks for its status when told it changed. When none does, none is showing it, and
// git is not asked about hints nobody would hear the answer to: an agent editing files with the Code surface closed
// would otherwise run a status for every file event
it('asks git nothing about a hint while no window has asked for the status it was last told changed', async () => {
  refreshSnapshot.mockResolvedValue({ ...NOTHING, status: true });
  const { hint, reconcile, windowAsks } = await sourceControl();
  expect(await checksOf(hint), 'the first is checked and announced').toEqual(['noted']);

  expect(await checksOf(hint), 'nobody asked, so nobody is looking').toEqual([]);
  expect(await checksOf(reconcile), 'nor when a command or a turn ended').toEqual([]);

  expect(await checksOf(windowAsks), 'what was put off is checked once a window asks').toEqual(['everything']);
  expect(await checksOf(windowAsks), 'and once').toEqual([]);
});

it('checks at once for a window that gained focus, which is somebody looking', async () => {
  refreshSnapshot.mockResolvedValue({ ...NOTHING, status: true });
  const { hint, reconcile } = await sourceControl();
  await hint();

  expect(await checksOf(() => reconcile(true))).toEqual(['everything']);
});

// Writing git's index holds its lock, in which a git run from a terminal is refused: it is done when a terminal command
// or an agent's turn has just ended, and never because a window gained focus or asked
it('lets git write its index when a command or a turn ended, and at no other check', async () => {
  refreshSnapshot.mockResolvedValue({ ...NOTHING, status: true });
  const { hint, reconcile, windowAsks } = await sourceControl();
  const andAWindowAsked = async (make: () => Promise<unknown>) => {
    const checks = await checksOf(make);
    await windowAsks();
    return checks;
  };

  expect(await andAWindowAsked(() => reconcile())).toEqual(['everything, may write the index']);
  expect(await andAWindowAsked(() => reconcile(true))).toEqual(['everything']);
  expect(await andAWindowAsked(hint)).toEqual(['noted']);

  await hint();
  await reconcile();
  expect(await checksOf(windowAsks), 'nor when a check that was put off is made').toEqual(['everything']);
});

it('announces nothing of a folder it no longer shows, and checks nothing of the new one for what was done to the old', async () => {
  let endCheck: (changed: RepositoryChange) => void = () => {};
  let endStage: () => void = () => {};
  refreshSnapshot.mockImplementation(
    () =>
      new Promise((resolve) => {
        endCheck = resolve;
      }),
  );
  vi.spyOn(AppGitRepository.prototype, 'stageFiles').mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        endStage = resolve;
      }),
  );
  const { app, clock, announced, hint } = await sourceControl();

  // A check and a write of the first folder are under way when the second is shown
  await hint();
  const staged = app.ask('sourceControl', { type: 'stage', directory, paths: ['a.txt'] }, asWindow);
  await app.settle();
  refreshSnapshot.mockClear();
  await app.send('sourceControl', { type: 'FOLDER_SHOWN', directory: '/another' });

  endCheck({ ...NOTHING, status: true });
  endStage();
  await staged;
  await clock.run(200);
  await app.settle();

  expect(announced()).toEqual([]);
  expect(refreshSnapshot).not.toHaveBeenCalled();
});
