// Units of writes: what waits for one to commit, and the refusal of a write on the wrong side of one. A step of a machine and
// a command run in a unit, so a row that is written outside was written after an `await`, where nothing undoes it when what
// it belongs to fails. What is kept elsewhere than in the data is the other way around: written inside a unit, it would stay
// when the unit is undone. And what was ended so that all of the data could be replaced writes nothing into what came in its
// place, though its code may still run.

/** The code of the refusal of a write outside a unit */
export const WROTE_OUTSIDE_A_STEP = 'WROTE_OUTSIDE_A_STEP';

export class WriteOutsideUnitError extends Error {
  readonly code = WROTE_OUTSIDE_A_STEP;

  constructor(operation: string) {
    super(`${WROTE_OUTSIDE_A_STEP}: Cannot call ${operation}() outside a @apackdev/state step or explicit transact() unit.`);
    this.name = 'WriteOutsideUnitError';
  }
}

/** The code of the refusal, inside a unit, of a write that is no part of it */
export const WROTE_INSIDE_A_STEP = 'WROTE_INSIDE_A_STEP';

export class WriteInsideUnitError extends Error {
  readonly code = WROTE_INSIDE_A_STEP;

  constructor(operation: string) {
    super(
      `${WROTE_INSIDE_A_STEP}: Cannot call ${operation}() inside a @apackdev/state step, a command or a transact() unit, which may `
        + 'still be undone. Call it in afterCommit(), or where no unit is open.',
    );
    this.name = 'WriteInsideUnitError';
  }
}

/** The code of the refusal of a write by what was ended before all of the data was replaced */
export const WROTE_AFTER_ITS_END = 'WROTE_AFTER_ITS_END';

export class WriteAfterEndError extends Error {
  readonly code = WROTE_AFTER_ITS_END;

  constructor(operation: string) {
    super(
      `${WROTE_AFTER_ITS_END}: Cannot call ${operation}() from what was ended before all of the data was reset or restored from a `
        + 'backup. Stop when the `signal` you were given aborts.',
    );
    this.name = 'WriteAfterEndError';
  }
}

/** What the code that runs now is part of, as far as a write asks */
export interface _WritingWork {
  /** Whether it has to write in units */
  readonly needsUnits: boolean;
  /** Whether it was ended, and all of the data was replaced since it began */
  readonly isOver: boolean;
}

const workReaders = new Set<() => _WritingWork | undefined>();

/**
 * Registers a reader of the async context, which says what the code that runs now is part of. It is Node's, and a window
 * loads this module.
 *
 * @internal
 */
export function _registerWritingWork(read: () => _WritingWork | undefined): () => void {
  workReaders.add(read);
  return () => {
    workReaders.delete(read);
  };
}

interface Waiting {
  readonly committed: () => void;
  readonly undone?: () => void;
}

/** The units open on one database, each in the one before it */
export interface WriteUnits {
  /** Runs `unit`, which opens one of the database's own */
  run<T>(unit: () => T): T;
  isOpen(): boolean;
  /** Throws where a write needs a unit and none is open, and where what writes is over */
  assertOpen(operation: string): void;
  /** Throws where one is open, for a write that is no part of it */
  assertNone(operation: string): void;
  /** Runs `committed` once the outermost unit has committed, or `undone` once one that it was asked in is undone. At once when none is open */
  afterCommit(committed: () => void, undone?: () => void): void;
  /** Whether a write outside a unit is refused, wherever it comes from; answers what it was */
  enforce(enforced: boolean): boolean;
}

export function createWriteUnits(enforced: boolean): WriteUnits {
  let isEnforced = enforced;
  /** What waits, by the unit it was asked in, the outermost first */
  const open: Waiting[][] = [];

  const tell = (what: string, run: (() => void) | undefined) => {
    try {
      run?.();
    } catch (error) {
      console.error(`[ears] ${what} callback failed:`, error);
    }
  };

  return {
    run(unit) {
      open.push([]);
      let committed = false;
      try {
        const result = unit();
        committed = true;
        return result;
      } finally {
        const waiting = open.pop()!;
        const outer = open.at(-1);
        if (!committed) for (const { undone } of waiting.toReversed()) tell('Rollback', undone);
        else if (outer) outer.push(...waiting);
        else for (const { committed: run } of waiting) tell('Post-commit', run);
      }
    },
    isOpen: () => open.length > 0,
    assertOpen(operation) {
      let needsUnit = isEnforced;
      for (const read of workReaders) {
        const work = read();
        if (work?.isOver) throw new WriteAfterEndError(operation);
        needsUnit ||= work?.needsUnits === true;
      }
      if (needsUnit && open.length === 0) throw new WriteOutsideUnitError(operation);
    },
    assertNone(operation) {
      if (open.length > 0) throw new WriteInsideUnitError(operation);
    },
    afterCommit(committed, undone) {
      const unit = open.at(-1);
      if (unit) unit.push({ committed, ...(undone && { undone }) });
      else committed();
    },
    enforce(next) {
      const before = isEnforced;
      isEnforced = next;
      return before;
    },
  };
}
