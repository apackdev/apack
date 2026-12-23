// What is done to threads: by a window, and by the app's own code (`ask('threads', 'pin', { … })`).
import type { IdOf } from '@apackdev/sdk/define';
import { afterCommit } from '@apackdev/sdk/ears';
import type { CommandScope } from '@apackdev/sdk/framework';
import { RepositoryError } from '@apackdev/sdk/repositories';
import { removeThreadRows } from '#features/agents/be/repository.ts';
import { endTurn } from '#features/agents/be/turn.ts';
import { query } from '#generated/ears.ts';
import { tell } from '#generated/events.ts';
import { threadCommands, threadQueries } from './repository/index.ts';
import { cliService } from '#features/code/be/services/cli.ts';
import { codexService } from '#features/code/be/services/codex/index.ts';
import { exportThreads } from './export-threads.ts';
import { searchThreads } from './find.ts';
import { importThreads } from './import-threads.ts';
import type { ThreadLinkRelation } from './types.ts';

export interface ThreadLink {
  relation: ThreadLinkRelation;
  id: IdOf;
}

/** What a thread says of itself */
export interface ThreadFields {
  topic: string;
  /** What it is about, at length */
  instructions: string;
  status: string;
  tags: string[];
  /** The threads it leads to, and those that block it. Which one it stands under is that one's to say */
  linkedThreads: ThreadLink[];
}

export interface NewThread extends Partial<ThreadFields> {
  topic: string;
  /** The thread it is to stand under */
  parent?: IdOf;
}

type Refuse = CommandScope<'gone' | 'invalid'>['refuse'];

export const threadsCommands = {
  /** Makes a thread, and answers its id */
  create({ parent, linkedThreads = [], ...fields }: NewThread, { refuse }: CommandScope<'gone' | 'invalid'>): IdOf {
    hasName(fields, refuse);
    const { id } = threadCommands.create({ instructions: '', ...fields });
    link(id, linkedThreads, refuse);
    if (parent) link(existing(parent, refuse), [{ relation: 'parent_of', id }], refuse);
    return id;
  },

  /** Changes what a thread says of itself: what is given, and nothing else. The flows are told of a status */
  update({ id, ...changes }: Partial<ThreadFields> & { id: IdOf }, { refuse }: CommandScope<'gone' | 'invalid'>): void {
    hasName(changes, refuse);
    orRefuse(refuse, () => threadCommands.update(existing(id, refuse), changes));
    const { status } = changes;
    if (status === undefined) return;
    const payload = { threadId: id, status, userInduced: true };
    afterCommit(() => tell('brain', { type: 'TRIGGER_BRAIN_EVENT', eventType: 'thread.status.changed', payload }));
  },

  /** Keeps threads first in the lists and open in every window, or no longer does */
  pin({ ids, pinned }: { ids: readonly IdOf[]; pinned: boolean }): void {
    for (const id of ids.filter(exists)) threadCommands.update(id, { pinned });
  },

  /** Puts threads away, out of every list but the archive's, or brings them back */
  archive({ ids, archived }: { ids: readonly IdOf[]; archived: boolean }): void {
    for (const id of ids.filter(exists)) threadCommands.update(id, { archived });
  },

  /** Puts threads under another, each from under the one it stood under before */
  setParent({ ids, parent }: { ids: readonly IdOf[]; parent: IdOf }, { refuse }: CommandScope<'gone' | 'invalid'>): void {
    const children = ids.filter((id) => id !== parent && exists(id));
    const [above] = threadCommands.setParent(existing(parent, refuse), children).skipped;
    if (above) throw refuse('invalid', `${nameOf(parent)} stands under ${nameOf(above)} itself`);
  },

  /** Deletes threads with all that was said in them, and ends what their agents do. With a pinned one among them all stay */
  delete({ ids }: { ids: readonly IdOf[] }, { refuse }: CommandScope<'pinned'>): void {
    const threads = ids.filter(exists);
    const pinned = threads.find((id) => threadQueries.byId(id)?.pinned);
    if (pinned) throw refuse('pinned', `${nameOf(pinned)} is pinned. Unpin it to delete it`);
    for (const id of threads) {
      void endTurn(id);
      removeThreadRows(id);
      // The flows of the chat run the agents themselves, and each ends its own
      cliService.claudeCode.endTurn(id);
      codexService.endTurn(id);
      threadCommands.delete(id);
    }
  },

  /** What the box over the threads beside the chat finds: the same as the search across everything, which asks the feature's `search` */
  find: searchThreads,

  /** Writes every thread that isn't archived to a folder, with all that was said in it */
  export({ directory }: { directory: string }): { filePath: string; threadCount: number } {
    const { filePath, threadCount } = exportThreads(directory);
    return { filePath, threadCount };
  },

  /** Takes in the threads of a folder they were exported to, and answers how many, with why the others weren't */
  import({ directory }: { directory: string }, { refuse }: CommandScope<'invalid'>): { count: number; errors: string[] } {
    const { created, errors } = importThreads(directory);
    if (created === 0 && errors.length > 0) throw refuse('invalid', errors.join('\n'));
    return { count: created, errors };
  },
};

const exists = (id: IdOf): boolean => query.ids(id).ofType('Thread').exists();
const nameOf = (id: IdOf): string => `"${threadQueries.byId(id)!.topic}"`;

function existing(id: IdOf, refuse: Refuse): IdOf {
  if (!exists(id)) throw refuse('gone', 'That thread was deleted');
  return id;
}

function hasName({ topic }: { topic?: string }, refuse: Refuse): void {
  if (topic !== undefined && !topic.trim()) throw refuse('invalid', 'A thread needs a name');
}

const link = (id: IdOf, links: readonly ThreadLink[], refuse: Refuse): void => orRefuse(refuse, () => threadCommands.addLinks(id, links));

/** Tells whoever asked what the repository says no to: a link that closes a loop, by the threads it goes through */
function orRefuse(refuse: Refuse, act: () => void): void {
  try {
    act();
  } catch (error) {
    throw error instanceof RepositoryError ? refuse('invalid', error.message) : error;
  }
}
