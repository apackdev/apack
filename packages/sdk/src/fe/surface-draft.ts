// What a surface's components hold that the user has not saved yet, kept where a remount cannot reach it.
import { ref, type Ref } from 'vue';
import type { FeatureRef } from '../ids/index.ts';
import { windowMemory } from './window-memory.ts';

/**
 * A value a surface's component holds for the user until it is saved: typed text, a form's fields, a selection.
 *
 * **A remount does not lose it.** When the window connects to the API again, as it does once the API has restarted,
 * the shell accepts every pack again, restarts each surface, and remounts the surface pane for the new generation.
 * A `ref` in the component goes with it; this one is kept by the surface's ref and the draft's `name`, so the
 * remounted component is handed the same ref, holding what was typed.
 *
 * It lasts as long as the window, not across a restart of the app: what must survive that is saved, through the
 * surface's system or `surfaceStorage`. `name` is the surface's own, scoped to it as a storage name is.
 */
export function useSurfaceDraft<T>(surface: FeatureRef, name: string, initial: T): Ref<T> {
  const memory = windowMemory();
  const key = `surface-draft:${surface}:${name}`;
  let draft = memory.get(key) as Ref<T> | undefined;
  if (!draft) memory.set(key, (draft = ref(initial) as Ref<T>));
  return draft;
}
