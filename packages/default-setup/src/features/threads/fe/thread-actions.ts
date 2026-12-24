// What a person does to threads, from a row, a tab, the title of the open chat or a thread's own page. Each asks first where
// it takes something away, and says what went wrong, which nobody else says of a command.
import type { Outcome } from '@apackdev/state';
import { confirm, notify } from '@apackdev/sdk/fe';
import type { NewThread, ThreadFields } from '#features/threads/be/commands.ts';
import type { ThreadRow } from '#features/threads/be/thread-list.ts';
import { ask } from '#generated/events.ts';
import { openSurface } from '#generated/fe.ts';

/** What there is to know of a thread to do something to it */
export type Thread = Pick<ThreadRow, 'id' | 'topic' | 'pinned'>;

export const nameOf = ({ topic }: Pick<ThreadRow, 'topic'>): string => topic || 'Untitled thread';

/** Shows its own page, whatever the window has in front */
export const openDetails = (threadId: string): void => openSurface('threads', { type: 'VIEW_THREAD', threadId });

/** Opens its chat with what was made in it in front */
export const openArtifacts = (threadId: string): void => openSurface('threads', { type: 'OPEN_THREAD_CHAT', threadId });

/** Makes a thread. Its form says itself what went wrong, as `change` leaves to the page it is for */
export const create = (thread: NewThread) => ask('threads', 'create', { ...thread });

/** Changes what a thread says of itself */
export const change = (id: ThreadRow['id'], changes: Partial<ThreadFields>) => ask('threads', 'update', { id, ...changes });

export const rename = (thread: Thread, topic: string): Promise<boolean> => update('rename', [thread], { topic });
export const setStatus = (threads: readonly Thread[], status: string): Promise<boolean> =>
  update('change the status of', threads, { status });

export const setPinned = (threads: readonly Thread[], pinned: boolean): Promise<boolean> =>
  told(pinned ? 'pin' : 'unpin', threads, ask('threads', 'pin', { ids: idsOf(threads), pinned }));

/** Puts them away, out of every list but the archive's. It asks first where `isAsked`, which the settings say (`skipArchiveConfirm`) */
export async function archive(threads: readonly Thread[], isAsked: boolean): Promise<boolean> {
  if (isKept('archive', threads)) return false;
  const question = {
    title: `Archive ${named(threads)}?`,
    text: `${threads.length === 1 ? "It's" : "They're"} hidden from your lists until you unarchive ${threads.length === 1 ? 'it' : 'them'}.`,
    action: 'Archive',
  };
  if (isAsked && !(await confirm(question))) return false;
  return told('archive', threads, ask('threads', 'archive', { ids: idsOf(threads), archived: true }));
}

export const bringBack = (threads: readonly Thread[]): Promise<boolean> =>
  told('unarchive', threads, ask('threads', 'archive', { ids: idsOf(threads), archived: false }));

/** Deletes them, once the person is sure */
export async function remove(threads: readonly Thread[]): Promise<boolean> {
  if (isKept('delete', threads)) return false;
  const text = `${threads.length === 1 ? 'Its' : 'Their'} messages and artifacts are deleted too. This can't be undone.`;
  if (!(await confirm({ title: `Delete ${named(threads)}?`, text, action: 'Delete', danger: true }))) return false;
  return told('delete', threads, ask('threads', 'delete', { ids: idsOf(threads) }));
}

/** Puts them under another thread */
export const setParent = (threads: readonly Thread[], parent: Thread): Promise<boolean> =>
  told('move', threads, ask('threads', 'setParent', { ids: idsOf(threads), parent: parent.id }));

/** Copies their short codes, one to a line */
export async function copyCodes(threads: readonly ThreadRow[]): Promise<void> {
  try {
    await navigator.clipboard.writeText(threads.map(({ shortCode }) => shortCode).join('\n'));
  } catch (error) {
    tellFailure(threads.length === 1 ? 'copy the short code of' : 'copy the short codes of', threads, error as Error);
  }
}

const idsOf = (threads: readonly Thread[]) => threads.map(({ id }) => id);

/** As a sentence names them */
const named = (threads: readonly Thread[]): string => (threads.length === 1 ? `“${nameOf(threads[0])}”` : `${threads.length} threads`);

/** A pinned thread is neither put away, deleted nor closed: says so where there is one among them, and answers whether there is */
export function isKept(what: string, threads: readonly Thread[]): boolean {
  const pinned = threads.find((thread) => thread.pinned);
  if (pinned) notify({ kind: 'info', title: `“${nameOf(pinned)}” is pinned`, text: `Unpin it to ${what} it.` });
  return pinned !== undefined;
}

/** Changes the same in each of them */
const update = (what: string, threads: readonly Thread[], changes: Partial<ThreadFields>): Promise<boolean> =>
  told(what, threads, ...threads.map(({ id }) => change(id, changes)));

export function tellFailure(what: string, threads: readonly Thread[], { message }: { message: string }): void {
  notify({ kind: 'error', title: `Couldn't ${what} ${named(threads)}`, text: message });
}

/** Answers whether all of it was done, and says so where it wasn't */
async function told(
  what: string,
  threads: readonly Thread[],
  ...asked: Promise<Outcome<unknown, { message: string }>>[]
): Promise<boolean> {
  const failed = (await Promise.all(asked)).find((outcome) => !outcome.ok);
  if (failed && !failed.ok) tellFailure(what, threads, failed.failure);
  return failed === undefined;
}
