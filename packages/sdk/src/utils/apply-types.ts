/** What became of the items of one entry. With any that couldn't be written, the run failed */
export interface ApplyResult {
  created: number;
  updated: number;
  skipped: number;
  /** Which items couldn't be written, each with why */
  errors?: string[];
}

/** The same, of an import: the user asked for the content, where an apply brings what is there to what the pack ships */
export type ImportResult = ApplyResult;

export type ContentSelection = true | ReadonlySet<string>;

/**
 * What an import does with what is there: keeps it, writes over it whatever the user made of it, or first deletes every row of
 * the types that it writes
 */
export type ImportMode = 'keep-existing' | 'replace-on-collision' | 'wipe-and-replace';

/**
 * What was last written of an item: the type of its row, the hash of the item, and for each field a hash of its value, which is
 * how the next apply finds what the user has changed
 */
export interface AppliedItem {
  entityType?: string;
  contentHash?: string;
  parts: Record<string, string>;
}

/**
 * What an apply knows and what it did, by content key. An import starts with nothing in `before`: it takes nothing for a change
 * or a deletion of the user's, and removes nothing
 */
export interface ApplyRecord {
  /** What was last written of each item */
  before: ReadonlyMap<string, AppliedItem>;
  /** What this run wrote. Of any other item, `before` still says what its row holds */
  written: Map<string, AppliedItem>;
  /** The items that the content no longer has and whose rows are gone */
  removed: Set<string>;
}

export const applyRecord = (before: ReadonlyMap<string, AppliedItem> = new Map()): ApplyRecord => ({
  before,
  written: new Map(),
  removed: new Set(),
});

export interface ApplyContext {
  compiledDir: string;
  /** The items to write, by their labels. Without it, all of them */
  include?: ContentSelection;
  /** An import's. An apply has none, and never writes over what the user did */
  mode?: ImportMode;
  /**
   * The entity types that this import has deleted all rows of so far (`wipe-and-replace`). Several entries of a pack may
   * write one type, and the second mustn't delete what the first has just written.
   */
  wiped?: Set<string>;
  /** An apply's record, and an import's where what it writes is to be known to the next apply */
  applied?: ApplyRecord;
  log: (...args: unknown[]) => void;
}

export interface ContentApplier {
  key: string;
  apply(ctx: ApplyContext): ApplyResult;
}
