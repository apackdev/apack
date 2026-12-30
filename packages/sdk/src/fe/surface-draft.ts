// What a person typed in a surface and hasn't saved yet, kept where neither a remount nor a restart of the app reaches it.
import { effectScope, ref, watch, type Ref } from 'vue';
import type { FeatureRef } from '../ids/index.ts';
import { isEqual, isPlainObject } from '../utils/shared.ts';
import { windowDrafts } from './window-drafts.ts';
import { windowMemory } from './window-memory.ts';

/** A surface's drafts. The names are the surface's; the prefix is not its business */
export interface SurfaceDrafts {
  names(): string[];
  /** What was kept, as this surface kept it, which a version before this one may have done in another way */
  get(name: string): unknown;
  /** Keeps plain data under a name, in the place of what was there. `undefined` lets go of it */
  set(name: string, draft: unknown): void;
}

/**
 * What a surface's state holds of what a person typed, for when the window opens the next time. A component has
 * `useSurfaceDraft`, and a form over something stored `useDraft`. Let go of each once it is saved, or given up.
 */
export function surfaceDrafts(surface: FeatureRef): SurfaceDrafts {
  const prefix = `surface-draft:${surface}:`;
  return {
    names: () => [...windowDrafts().names()].filter((name) => name.startsWith(prefix)).map((name) => name.slice(prefix.length)),
    get: (name) => windowDrafts().get(prefix + name),
    set: (name, draft) => windowDrafts().set(prefix + name, draft),
  };
}

/**
 * A value a surface's component holds for the user until it is saved or sent: typed text, a form's fields, a choice.
 *
 * **Neither a remount nor a restart loses it.** When the window connects to the API again, as it does once the API has
 * restarted, the shell restarts each surface and mounts its components anew: they are handed the same ref, holding what
 * was typed. And while it is another than `initial` it is kept on disk, for when the window opens the next time.
 *
 * So it is let go of by setting it back to `initial`, which whoever saved or sent it does. `name` is the surface's own,
 * and another one when the shape of the value changes. What is only of the moment is `useSurfaceMemory`, and a secret is
 * neither: it is held by its component alone.
 */
export function useSurfaceDraft<T>(surface: FeatureRef, name: string, initial: T): Ref<T> {
  const memory = windowMemory();
  const key = `surface-draft:${surface}:${name}`;
  const known = memory.get(key) as Ref<T> | undefined;
  if (known) return known;

  const drafts = surfaceDrafts(surface);
  const kept = drafts.get(name) as T | undefined;
  // The value may be changed in place, and `initial` with it
  const untouched = asKept(initial);
  const draft = ref(kept === undefined ? initial : kept) as Ref<T>;
  memory.set(key, draft);
  // For as long as the window has it, whichever component was the first to ask
  effectScope(true).run(() =>
    watch(
      draft,
      (value) => {
        const now = asKept(value);
        drafts.set(name, isEqual(now, untouched) ? undefined : now);
      },
      { deep: true, immediate: true },
    ),
  );
  return draft;
}

/** A copy of plain data as it is on disk, where a member that is `undefined` isn't there */
function asKept(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(asKept);
  if (!isPlainObject(value)) return value;
  const there = Object.entries(value).filter(([, member]) => member !== undefined);
  return Object.fromEntries(there.map(([key, member]) => [key, asKept(member)]));
}
