// What a surface's components have for as long as the window is open.
import { ref, type Ref } from 'vue';
import type { FeatureRef } from '../ids/index.ts';
import { windowMemory } from './window-memory.ts';

/**
 * A value of the moment that a remount must not take along: what is folded out, what a list is searched for. When the
 * window connects to the API again its components are mounted anew, and are handed the same ref. It goes with the window:
 * what a person typed and would miss is a draft (`useSurfaceDraft`), and what they chose is stored (`surfaceStorage`).
 */
export function useSurfaceMemory<T>(surface: FeatureRef, name: string, initial: T): Ref<T> {
  const memory = windowMemory();
  const key = `surface-memory:${surface}:${name}`;
  let value = memory.get(key) as Ref<T> | undefined;
  if (!value) memory.set(key, (value = ref(initial) as Ref<T>));
  return value;
}
