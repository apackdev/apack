// What is done to threads: by a window, and by the app's own code (`ask('threads', { type: 'pin', … })`).
import type { SearchArgs } from '@apackdev/sdk/define';
import { afterCommit } from '@apackdev/sdk/ears';
import type { CommandScope, FeatureCommands } from '@apackdev/sdk/framework';
import { RepositoryError } from '@apackdev/sdk/repositories';
import { removeThreadRows } from '#features/agents/be/repository.ts';
import { endTurn } from '#features/agents/be/turn.ts';
import { EARS, query } from '#generated/ears.ts';
import { tell } from '#generated/events.ts';
import { repository } from '#generated/repository.ts';
import { services } from '#generated/services.ts';
import { exportThreads } from './export-threads.ts';
import { searchThreads, type ThreadHit } from './find.ts';
import { importThreads } from './import-threads.ts';
import type { ThreadLinkRelation } from './types.ts';

export interface ThreadLink {
  relation: ThreadLinkRelation;
  id: EARS.EntityId;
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
  parent?: EARS.EntityId;
}

type Refuse = CommandScope<'gone' | 'invalid'>['refuse'];

export const threadsCommands = {
  /** Makes a thread, and answers its id */
  create: {
    refuses: ['gone', 'invalid'],
    run({ parent, linkedThreads = [], ...fields }: NewThread, { refuse }: CommandScope<'gone' | 'invalid'>): EARS.EntityId {
      hasName(fields, refuse);
      const { id } = repository.threadCommands.create({ instructions: '', ...fields });
      link(id, linkedThreads, refuse);
      if (parent) link(existing(parent, refuse), [{ relation: EARS.RelKind.PARENT_OF, id }], refuse);
      return id;
    },
  },

  /** Changes what a thread says of itself: what is given, and nothing else. The flows are told of a status */
  update: {
    refuses: ['gone', 'invalid'],
    run({ id, ...changes }: Partial<ThreadFields> & { id: EARS.EntityId }, { refuse }: CommandScope<'gone' | 'invalid'>): void {
      hasName(changes, refuse);
      orRefuse(refuse, () => repository.threadCommands.update(existing(id, refuse), changes));
      const { status } = changes;
      if (status === undefined) return;
      const payload = { threadId: id, status, userInduced: true };
      afterCommit(() => tell('brain', { type: 'TRIGGER_BRAIN_EVENT', eventType: 'thread.status.changed', payload }));
    },
  },

  /** Keeps threads first in the lists and open in every window, or no longer does */
  pin: {
    run({ ids, pinned }: { ids: readonly EARS.EntityId[]; pinned: boolean }): void {
      for (const id of ids.filter(exists)) repository.threadCommands.update(id, { pinned });
    },
  },

  /** Puts threads away, out of every list but the archive's, or brings them back */
  archive: {
    run({ ids, archived }: { ids: readonly EARS.EntityId[]; archived: boolean }): void {
      for (const id of ids.filter(exists)) repository.threadCommands.update(id, { archived });
    },
  },

  /** Puts threads under another, each from under the one it stood under before */
  setParent: {
    refuses: ['gone', 'invalid'],
    run({ ids, parent }: { ids: readonly EARS.EntityId[]; parent: EARS.EntityId }, { refuse }: CommandScope<'gone' | 'invalid'>): void {
      const children = ids.filter((id) => id !== parent && exists(id));
      const [above] = repository.threadCommands.setParent(existing(parent, refuse), children).skipped;
      if (above) throw refuse('invalid', `${nameOf(parent)} stands under ${nameOf(above)} itself`);
    },
  },

  /** Deletes threads with all that was said in them, and ends what their agents do. With a pinned one among them all stay */
  delete: {
    refuses: ['pinned'],
    run({ ids }: { ids: readonly EARS.EntityId[] }, { refuse }: CommandScope<'pinned'>): void {
      const threads = ids.filter(exists);
      const pinned = threads.find((id) => repository.threadQueries.byId(id)?.pinned);
      if (pinned) throw refuse('pinned', `${nameOf(pinned)} is pinned. Unpin it to delete it`);
      for (const id of threads) {
        void endTurn(id);
        removeThreadRows(id);
        // The flows of the chat run the agents themselves, and each ends its own
        services.cli.claudeCode.endTurn(id);
        services.codex.endTurn(id);
        repository.threadCommands.delete(id);
      }
    },
  },

  /** What the search across everything finds here */
  search: {
    run: (args: SearchArgs): ThreadHit[] => searchThreads(args),
  },

  /** Writes every thread that isn't archived to a folder, with all that was said in it */
  export: {
    run({ directory }: { directory: string }): { filePath: string; threadCount: number } {
      const { filePath, threadCount } = exportThreads(directory);
      return { filePath, threadCount };
    },
  },

  /** Takes in the threads of a folder they were exported to, and answers how many, with why the others weren't */
  import: {
    refuses: ['invalid'],
    run({ directory }: { directory: string }, { refuse }: CommandScope<'invalid'>): { count: number; errors: string[] } {
      const { created, errors } = importThreads(directory);
      if (created === 0 && errors.length > 0) throw refuse('invalid', errors.join('\n'));
      return { count: created, errors };
    },
  },
} satisfies FeatureCommands;

const exists = (id: EARS.EntityId): boolean => query.ids(id).ofType(EARS.Entity.Thread).exists();
const nameOf = (id: EARS.EntityId): string => `"${repository.threadQueries.byId(id)!.topic}"`;

function existing(id: EARS.EntityId, refuse: Refuse): EARS.EntityId {
  if (!exists(id)) throw refuse('gone', 'That thread was deleted');
  return id;
}

function hasName({ topic }: { topic?: string }, refuse: Refuse): void {
  if (topic !== undefined && !topic.trim()) throw refuse('invalid', 'A thread needs a name');
}

const link = (id: EARS.EntityId, links: readonly ThreadLink[], refuse: Refuse): void =>
  orRefuse(refuse, () => repository.threadCommands.addLinks(id, links));

/** Tells whoever asked what the repository says no to: a link that closes a loop, by the threads it goes through */
function orRefuse(refuse: Refuse, act: () => void): void {
  try {
    act();
  } catch (error) {
    throw error instanceof RepositoryError ? refuse('invalid', error.message) : error;
  }
}
