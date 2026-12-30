// What was typed in this window and isn't saved, by name. The app keeps it on disk, so it is there again when the window
// opens the next time, whatever ended it: a quit, an update or a crash.
import { boundFeHost } from '../runtime/fe-host.ts';

/** Where a window keeps its drafts, each of them plain data */
export interface DraftStore {
  names(): Iterable<string>;
  get(name: string): unknown;
  /** Keeps this in the place of what was kept under the name. `undefined` lets go of it */
  set(name: string, draft: unknown): void;
}

/** Those of a host that keeps none, as a test's: they last as long as it is bound */
const unkept = new WeakMap<object, DraftStore>();

/** This window's drafts */
export function windowDrafts(): DraftStore {
  const host = boundFeHost();
  const drafts = host.drafts ?? unkept.get(host);
  if (drafts) return drafts;
  const inMemory = new Map<string, unknown>();
  const store: DraftStore = {
    names: () => inMemory.keys(),
    get: (name) => inMemory.get(name),
    set: (name, draft) => void (draft === undefined ? inMemory.delete(name) : inMemory.set(name, draft)),
  };
  unkept.set(host, store);
  return store;
}
