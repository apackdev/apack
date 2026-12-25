// What becomes of one item of a pack's content, decided in one place: by what the last apply wrote of it, what the pack ships now,
// and what is in the database. What the user made of an item is theirs, unless they ask for the pack's.
import type { AppliedItem, ImportMode } from '../utils/apply.ts';

/** What is done with an item. The first two write */
export type Resolution =
  /** There is none, and the last apply wrote none: it is made */
  | 'create'
  /** The row is the pack's, or the user asked for the pack's: it gets this version */
  | 'update'
  /** The row has this version already */
  | 'unchanged'
  /** The user has changed the row since the last apply wrote it: it is theirs */
  | 'edited'
  /** There is a row with the item's identity that no pack wrote: it is the user's too */
  | 'user-owned'
  /** The user deleted the row that was written from it, for good or into the trash */
  | 'deleted'
  /** There is one, and the import is to keep what there is */
  | 'kept';

export interface MergeInput {
  /** What the last apply wrote of the item. An import is given nothing */
  applied?: AppliedItem;
  /** The hash of the item as the content has it, where its format makes one */
  incoming?: string;
  /** The item's row. Its hash is of the item it was last written from: one that no pack wrote has none */
  live?: { contentHash?: string; trashed?: boolean };
  /** What an import does with what is there. An apply has none */
  mode?: ImportMode;
  /** Whether the row no longer holds what `applied` says. It reads the row, so it is asked only where it decides */
  isEdited: () => boolean;
}

export function resolve({ applied, incoming, live, mode, isEdited }: MergeInput): Resolution {
  if (!live) return applied ? 'deleted' : 'create';
  // Whatever became of the row, since that is what the user asked for
  if (mode === 'replace-on-collision') return 'update';
  if (live.trashed) return 'deleted';
  if (mode === 'keep-existing') return 'kept';
  if (!live.contentHash) return 'user-owned';
  if (live.contentHash === incoming) return 'unchanged';
  // A pack's row of which nothing is recorded can't be told from an edited one. It is written once, and recorded from then on
  return applied && isEdited() ? 'edited' : 'update';
}
