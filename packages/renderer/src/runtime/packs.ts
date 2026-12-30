// This window's registered pack frontends, apart from the port that binds them, so the pack loader and the shell
// can reach them without importing the API client
import { onScopeDispose, shallowRef } from 'vue';
import { createFePackRegistry } from '@apackdev/host/fe';

/**
 * This window's registered frontends: the app's own, which main.ts registers, and each pack's, which the shell loads.
 * The SDK's frontend lookups (steps, designations, text editor extensions) read it once bound.
 */
export const fePacks = createFePackRegistry();

/**
 * What a pack brings for a place of the app's, asked for again whenever the packs change: this window is mounted before
 * any pack's frontend has loaded, since the shell loads each, the shipped one's too, once the backend says which run
 */
export function useAppExtension(place: string) {
  const component = shallowRef(fePacks.appExtension(place));
  onScopeDispose(
    fePacks.onChanged(() => {
      component.value = fePacks.appExtension(place);
    }),
  );
  return component;
}
