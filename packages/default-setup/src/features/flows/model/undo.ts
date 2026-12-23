// What undo and redo step through: every state something was in, for as long as it is open.

export interface Undoable<T> {
  present: T;
  past: readonly T[];
  future: readonly T[];
  /** What the last change was of, while the next one to the same thing adds to it: a word typed in a field is undone whole */
  of?: string;
}

/** How many changes can be taken back */
const LIMIT = 200;

export const undoable = <T>(present: T): Undoable<T> => ({ present, past: [], future: [] });

/** A change, after which there is nothing to redo. One that leaves everything as it was isn't one */
export function change<T>(states: Undoable<T>, present: T, of?: string): Undoable<T> {
  if (present === states.present) return states;
  const isMore = of !== undefined && of === states.of && states.past.length > 0;
  return { present, past: isMore ? states.past : [...states.past, states.present].slice(-LIMIT), future: [], of };
}

export function undo<T>({ present, past, future }: Undoable<T>): Undoable<T> {
  const before = past.at(-1);
  return before === undefined ? { present, past, future } : { present: before, past: past.slice(0, -1), future: [present, ...future] };
}

export function redo<T>({ present, past, future }: Undoable<T>): Undoable<T> {
  const [next, ...rest] = future;
  return next === undefined ? { present, past, future } : { present: next, past: [...past, present], future: rest };
}
