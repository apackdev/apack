// A folder's file watches, from when it is shown until it no longer is: a start that is no longer wanted is ended, one
// folder's are closed before the next folder's are opened, and what is reported after that is nobody's. The watcher is
// stood in for, so a start and a close take as long as the case says.
import { expect, it, vi } from 'vitest';
import type { AppGitRepository } from '#features/sourceControl/be/app-git-repository.ts';
import { watchRepository } from '#features/sourceControl/be/watch.ts';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

function watcher() {
  let report: (paths: string[] | null) => void = () => {};
  return {
    setGitRepository: vi.fn(),
    setChangeCallback: (callback: (paths: string[] | null) => void) => {
      report = callback;
    },
    startWatching: vi.fn(async (_signal: AbortSignal) => {}),
    stopWatching: vi.fn(async () => {}),
    check: vi.fn(async () => {}),
    reports: (paths: string[] | null = null) => report(paths),
  };
}

const repository = () => ({ noteChanged: vi.fn() }) as unknown as AppGitRepository & { noteChanged: ReturnType<typeof vi.fn> };
const started = (watched: ReturnType<typeof watcher>) => expect.poll(() => watched.startWatching.mock.calls.length).toBe(1);

it('notes with the repository what changed before it says something did', async () => {
  const selected = watcher();
  const over = repository();
  const noted = vi.fn(() => expect(over.noteChanged).toHaveBeenCalledWith(['a.txt']));
  watchRepository(selected, over, noted);
  await started(selected);

  selected.reports(['a.txt']);

  expect(noted).toHaveBeenCalledTimes(1);
});

it('ends a start that is under way when it is stopped, closes it once, and hears nothing of it after', async () => {
  const ready = deferred();
  const selected = watcher();
  selected.startWatching.mockImplementation(() => ready.promise);
  const changed = vi.fn();
  const watch = watchRepository(selected, repository(), changed);
  await started(selected);

  watch.stop();
  expect(selected.startWatching.mock.calls[0]![0].aborted).toBe(true);
  expect(selected.stopWatching).toHaveBeenCalledTimes(1);
  selected.reports();
  ready.resolve();
  await ready.promise;
  watch.stop();

  selected.reports();
  expect(changed).not.toHaveBeenCalled();
  expect(selected.stopWatching).toHaveBeenCalledTimes(1);
});

it("closes one folder's watches before it opens the next's, and opens none for a folder left meanwhile", async () => {
  const closed = deferred();
  const first = watcher();
  const passedBy = watcher();
  const latest = watcher();
  first.stopWatching.mockImplementation(() => closed.promise);
  const changed = vi.fn();
  const firstWatch = watchRepository(first, repository(), changed);
  await started(first);

  firstWatch.stop();
  watchRepository(passedBy, repository(), changed).stop();
  const latestWatch = watchRepository(latest, repository(), changed);
  first.reports();
  expect(changed, 'the folder left has nothing to say').not.toHaveBeenCalled();
  expect(latest.startWatching, 'the first is still closing').not.toHaveBeenCalled();

  closed.resolve();
  await started(latest);
  expect(passedBy.startWatching).not.toHaveBeenCalled();
  latest.reports();
  expect(changed).toHaveBeenCalledTimes(1);
  latestWatch.stop();
  expect(latest.stopWatching).toHaveBeenCalledTimes(1);
});

it('closes a start that failed, and still watches the next folder', async () => {
  const failed = watcher();
  const next = watcher();
  failed.startWatching.mockRejectedValue(new Error('Cannot start watching'));
  const changed = vi.fn();
  watchRepository(failed, repository(), changed);
  await expect.poll(() => failed.stopWatching.mock.calls.length).toBe(1);
  failed.reports();
  expect(changed).not.toHaveBeenCalled();

  watchRepository(next, repository(), changed);
  await started(next);
  next.reports();

  expect(changed).toHaveBeenCalledTimes(1);
});

it('brings the watches in line with the checkout while they are open, and not after', async () => {
  const selected = watcher();
  const watch = watchRepository(selected, repository(), () => {});
  await started(selected);

  await watch.check();
  watch.stop();
  await watch.check();

  expect(selected.check).toHaveBeenCalledTimes(1);
});
