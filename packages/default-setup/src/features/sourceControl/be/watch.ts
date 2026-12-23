// A folder's file watches, for as long as somebody wants them.
import type { GitWatcherService } from '@apackdev/git';
import { createLogger } from '@apackdev/sdk/logger';
import type { AppGitRepository } from './app-git-repository.ts';

const logger = createLogger('git-watcher');

type Watcher = Pick<GitWatcherService, 'setGitRepository' | 'setChangeCallback' | 'startWatching' | 'stopWatching' | 'check'>;

export interface RepositoryWatch {
  /** Brings the watches in line with the checkout: it may have become a repository, or a watch may have failed */
  check(): Promise<void>;
  stop(): void;
}

/** Settles once every watch that was stopped has closed, which is when the next folder's open: two folders are never watched at once */
let everyStoppedClosed: Promise<unknown> = Promise.resolve();

/**
 * Has `watcher` watch a repository from here until `stop`, and calls `changed` for what may be a change, which the
 * repository has noted by then
 */
export function watchRepository(watcher: Watcher, repository: AppGitRepository, changed: () => void): RepositoryWatch {
  const wanted = new AbortController();
  let isOpen = false;

  const close = () => {
    if (!isOpen) return;
    isOpen = false;
    const closing = watcher.stopWatching().catch((error: unknown) => logger.error('Git watcher lifecycle failed', { error }));
    everyStoppedClosed = Promise.all([everyStoppedClosed, closing]);
  };

  const open = async () => {
    await everyStoppedClosed;
    if (wanted.signal.aborted) return;
    isOpen = true;
    watcher.setGitRepository(repository);
    watcher.setChangeCallback((paths) => {
      if (!isOpen) return;
      repository.noteChanged(paths);
      changed();
    });
    await watcher.startWatching(wanted.signal);
  };

  void open().catch((error: unknown) => {
    if (!wanted.signal.aborted) logger.error('Git watcher lifecycle failed', { error });
    close();
  });

  return {
    check: () => (isOpen ? watcher.check() : Promise.resolve()),
    stop: () => {
      wanted.abort();
      close();
    },
  };
}
