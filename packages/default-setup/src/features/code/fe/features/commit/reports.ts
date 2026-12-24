// What the parts of source control's state report to the whole (`state.ts`), which holds what all of them show: the
// failure git gave last, how far along it is, and the reads one part's write asks of another.
import type { Read } from '@apackdev/state';
import type { GitFailure, GitProgressDuring, ProgressDuring, UndoableAfter } from '#features/sourceControl/be/types.ts';

export type Refusal = { message: string } & Partial<GitFailure>;

export type PartReport =
  | { type: 'GIT_FAILED'; failure: Refusal }
  /** What failed is being tried again, or was settled some other way */
  | { type: 'GIT_FAILURE_OVER' }
  | { type: 'PROGRESSED'; progress: GitProgressDuring }
  | { type: 'PROGRESS_OVER'; during: ProgressDuring }
  /** A write that Undo may take back was made */
  | { type: 'UNDOABLE_WRITTEN'; after: UndoableAfter }
  /** A stash took this message. One typed since is for the next, and stays */
  | { type: 'MESSAGE_USED'; message: string }
  | { type: 'STATUS_MOVED' }
  | { type: 'HISTORY_MOVED' };

/** The failures that keep git from reading anything at all, which a status that was read shows to be over */
const NOTHING_READ: readonly (GitFailure['code'] | undefined)[] = [
  'not-a-repository',
  'untrusted',
  'unsafe-ownership',
  'git-not-found',
  'developer-tools-missing',
  'git-too-old',
];

/** Whether git could read nothing at all, so that nothing is known of the checkout */
export const isNothingRead = (failure: Read<Refusal> | null): boolean => failure?.code !== undefined && NOTHING_READ.includes(failure.code);

/** Says why git did not do what a part asked of it */
export function failed({ failure }: { failure: Refusal }, { report }: { report(event: PartReport): void }): void {
  report({ type: 'GIT_FAILED', failure });
}

/** Says how far along git is, as it last said */
export function progressed(updates: readonly Read<GitProgressDuring>[], { report }: { report(event: PartReport): void }): void {
  const latest = updates.at(-1);
  if (latest) report({ type: 'PROGRESSED', progress: latest });
}
