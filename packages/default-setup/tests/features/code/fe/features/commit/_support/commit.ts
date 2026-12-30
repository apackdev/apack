// Source control's window half, started as the Code surface starts it, over a port that records what it asks: a case
// sends what the panel does, and answers what the backend is asked. The shell's questions are answered as it says.
import { onTestFinished } from 'vitest';
import { within, type EventsOf, type ShapeOf, type Value } from '@apackdev/state';
import type { RepositoryChange } from '@apackdev/git';
import { fakePrompts, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import type { CheckoutStatus } from '#features/sourceControl/be/types.ts';
import { commitState, type CommitShape } from '#features/code/fe/features/commit/state.ts';
import { startMachine } from '../../../_support/asks.ts';

type OpenShape = CommitShape['states']['open'];
type Parts = OpenShape['starts'];

/** What git says of a checkout in which nothing was changed, but for what a case names */
export const statusOf = (more: Partial<CheckoutStatus> = {}): CheckoutStatus => ({
  files: [],
  truncated: false,
  branch: 'main',
  hasUpstream: true,
  commitsAhead: 0,
  commitsBehind: 0,
  hasIdentity: true,
  watching: true,
  fetchSuspended: false,
  ...more,
});

/** A change that touched only the parts of a repository a case names */
export const changeOf = (more: Partial<RepositoryChange>): RepositoryChange => ({
  status: false,
  diffs: false,
  history: false,
  stashes: false,
  refs: false,
  worktrees: false,
  ...more,
});

/** Starts it over `directory`, where there is one, for the test that calls it. `confirm` is what the person says to every question */
export function startCommit({ directory = '/work/one', confirm = true }: { directory?: string | null; confirm?: boolean } = {}) {
  const prompts = fakePrompts({ confirm });
  // What a state asks as work of its own goes over the same port
  startFeTestRuntime({ prompts, client: { ask: (...asked) => h.port.ask(...asked) } });
  const h = startMachine(commitState, { reports: ['OPEN_DIFF', 'OPEN_FILE_TAB'] });
  onTestFinished(() => {
    h.stop();
    stopFeTestRuntime();
  });

  /** Has the surface start over a folder, as opening one or a reconnect does */
  const startOver = (folder: string) => h.send({ type: 'CODE_STARTED', directory: folder, openedDirectory: folder });
  if (directory !== null) {
    startOver(directory);
    h.reset();
  }

  return {
    ...h,
    prompts,
    startOver,
    /** What it holds of the folder that is open */
    open: (): Extract<Value<CommitShape>, { at: 'open.hidden' | 'open.shown' }> => {
      const value = h.read();
      if (!within(value, 'open')) throw new Error(`no folder is open: it is ${value.at}`);
      return value;
    },
    /** What one of its parts holds */
    part: <Name extends keyof Parts>(name: Name) => h.child(name) as Value<ShapeOf<Parts[Name]>>,
    tell: <Name extends keyof Parts>(name: Name, event: EventsOf<Parts[Name]>) => h.sys.send(h.childHandle(name) as never, event as never),
    /** What was asked of the backend, by name, in its order */
    asked: () => h.made.map(({ event }) => event.type),
    /** Asks for the status, as the panel does when it is opened */
    refresh: () => {
      h.send({ type: 'commit.REFRESH_STATUS' });
      return h.latestAsk('readStatus');
    },
  };
}

export type CommitHarness = ReturnType<typeof startCommit>;
