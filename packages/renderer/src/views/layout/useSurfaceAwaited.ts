import { computed, type ComputedRef } from 'vue';
import { useHostState } from '@apackdev/host/fe';

/**
 * Whether a pack still has to bring the surface this window opens with. The first of the app's own is open until then, which
 * nobody asked for: drawn, it would flash by at every start, and what it shows would be read for that.
 */
export function useSurfaceAwaited(): ComputedRef<boolean> {
  const { state: shell } = useHostState('application');
  return computed(() => {
    const { packFrontendsLoaded, wantsDefaultSurface, pendingSurfaceId } = shell.value.data;
    return !packFrontendsLoaded && (wantsDefaultSurface || pendingSurfaceId !== null);
  });
}
