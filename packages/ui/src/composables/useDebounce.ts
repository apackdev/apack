import { onBeforeUnmount, onUnmounted } from 'vue';

/**
 * Creates a debounced version of a function that delays invoking the callback
 * until after the specified delay has elapsed since the last time it was invoked.
 * A call still waiting when the component goes away is dropped, as a search nobody
 * will see is; what the user would lose is saved with `useDebouncedSave`.
 *
 * @param callback - The function to debounce
 * @param delay - The delay in milliseconds (default: 500ms)
 * @returns An object with the debounced function and a cancel method
 *
 * @example
 * ```typescript
 * const { debounced, cancel } = useDebounce(() => {
 *   console.log('Debounced!')
 * }, 1000)
 *
 * // Call multiple times - only executes once after 1 second
 * debounced()
 * debounced()
 * debounced()
 *
 * // Cancel pending execution
 * cancel()
 * ```
 */
export function useDebounce<Args extends unknown[]>(
  callback: (...args: Args) => unknown,
  delay: number = 500,
): {
  debounced: (...args: Args) => void;
  cancel: () => void;
  flush: () => void;
} {
  let timeoutId: NodeJS.Timeout | null = null;
  let pendingArgs: Args | null = null;

  const cancel = () => {
    if (timeoutId) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
    pendingArgs = null;
  };

  const flush = () => {
    if (timeoutId && pendingArgs) {
      clearTimeout(timeoutId);
      timeoutId = null;
      const args = pendingArgs;
      pendingArgs = null;
      callback(...args);
    }
  };

  const debounced = (...args: Args) => {
    cancel();
    pendingArgs = args;
    timeoutId = setTimeout(() => {
      pendingArgs = null;
      callback(...args);
    }, delay);
  };

  // Cancel on component unmount (don't flush — triggering state updates during
  // Vue teardown can cause child components to access destroyed resources)
  onUnmounted(() => {
    cancel();
  });

  return {
    debounced,
    cancel,
    flush,
  };
}

/**
 * Saves what the user types once they pause, and at once when the component goes away before they have: what was
 * typed last is never lost to the wait. A call made after that, as by a save that has just been answered, isn't
 * held back either, since nothing more will be typed.
 *
 * It saves while the component is still there, so `save` may emit.
 *
 * @param save - Saves what the component holds
 * @param delay - The pause to wait for in milliseconds (default: 500ms)
 *
 * @example
 * ```typescript
 * const tags = useSettingsDraft(() => props.settings.tags)
 * const { debounced: saveSoon } = useDebouncedSave(() => emit('update-setting', { path: ['tags'], value: tags.value }))
 * // <input v-model="tag.name" @input="saveSoon" />
 * ```
 */
export function useDebouncedSave<Args extends unknown[]>(
  save: (...args: Args) => unknown,
  delay: number = 500,
): ReturnType<typeof useDebounce<Args>> {
  const { debounced, cancel, flush } = useDebounce(save, delay);
  let isGone = false;

  onBeforeUnmount(() => {
    isGone = true;
    flush();
  });

  return {
    debounced: (...args: Args) => {
      if (isGone) save(...args);
      else debounced(...args);
    },
    cancel,
    flush,
  };
}
