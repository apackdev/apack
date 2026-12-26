// Views: a feature's named live reads. A feature lists them by name (`defineFeature`, `views`); a window subscribes to one
// with arguments (`useFeature`, `#generated/fe`), and the host runs it on the engine and runs it again after every commit
// that could change its result (`Ears.watch`), sending each changed result to that window alone.
//
// A view is a **pure read of the engine**, and of what the registered packs ship, which every view is read again for. The
// settings are among it: what the user chose is a row, so a view that reads a setting is run again when it changes.
// What it reads elsewhere — the clock, a module-level cache, a file — is not tracked, so its result would go stale
// without a word. It writes nothing. Arguments and results cross to the window as JSON, so both are plain data, and a
// view that finds nothing answers `null`: JSON has no `undefined`.
// `historyView` (`@apackdev/sdk/services`) makes one of the run history, which is a database of its own.
//
// Frontend-safe: nothing here imports but types, so what follows a view in a window and what runs it in the host share the wire
// types and the argument key without either reaching the other.
import type { Ears } from '../ears/types.ts';

/** One view: its arguments, as the window passes them, to what it reads. A view with no arguments takes none. */
export type ViewRead = (args: never) => unknown;

/** What a view of a database other than the app's carries: how that one runs a read again when it changes */
export interface WatchedElsewhere {
  readonly watch: Ears['watch'];
}

/** A feature's views by name */
export type ViewDefinitions = Readonly<Record<string, ViewRead>>;

/** The arguments a view takes, or `undefined` for one that takes none */
export type ViewArgs<Read> = Read extends () => unknown ? undefined : Read extends (args: infer Args) => unknown ? Args : never;

/** What a view returns */
export type ViewResult<Read> = Read extends (...args: never[]) => infer Result ? Result : never;

/**
 * One view normalized for `@apackdev/state`'s `Net['views']`: zero-arg views (`ViewArgs<Read> = undefined`)
 * become `args: {}`, matching `Net`'s `args: object` requirement while letting `follows` omit `args`.
 */
export type NetView<Read> = {
  args: [ViewArgs<Read>] extends [undefined] ? {} : ViewArgs<Read> extends object ? ViewArgs<Read> : {};
  result: ViewResult<Read>;
};

/** A feature's views normalized for `@apackdev/state`'s `Net['views'][Feature]`. */
export type NetViews<V> = [V] extends [never] ? {} : { [K in keyof V & string]: NetView<V[K]> };

/** What a window asks for: a feature's view, by the feature's ref and the view's name, with its arguments */
export interface ViewRequest {
  /** The feature that declares the view, `<packId>/<featureId>` */
  ref: string;
  /** The view's name, a key of the feature's `views` */
  view: string;
  /** Plain data; absent for a view that takes none */
  args?: unknown;
}

/**
 * What a subscription delivers: the view's result, or why there is none, with the number of the last commit it
 * reflects (`Ears.lastCommit`). A view that throws is still watched, so a later commit can bring a result back;
 * so is one whose pack isn't running, which a pack registering brings back.
 */
export type ViewUpdate<Result = unknown> = { ok: true; value: Result; commit: number } | { ok: false; error: string; commit: number };

/**
 * The key two requests share when they ask for the same thing: the ref, the view and the arguments with every
 * object's keys sorted, so `{ a, b }` and `{ b, a }` are one watch.
 */
export function viewKey(request: ViewRequest): string {
  return JSON.stringify([request.ref, request.view, sortedKeys(request.args ?? null)]);
}

function sortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedKeys);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sortedKeys((value as Record<string, unknown>)[key])]),
  );
}
