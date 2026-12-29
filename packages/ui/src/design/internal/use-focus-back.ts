import { watch } from 'vue';
import { keepFocus } from '../../composables/keepFocus.ts';

/**
 * For what opens over the page: `giveBack`, for `close-auto-focus`, gives the focus to what had it as it opened, or else
 * leaves it to reka-ui, which gives it to the button that opened it. After `leave` it stays where it is by then, for a
 * press beside what was open, which puts it there.
 */
export function useFocusBack(isOpen: () => boolean) {
  let goBack: (() => boolean) | undefined;
  watch(
    isOpen,
    (open) => {
      if (open) goBack = keepFocus();
    },
    { flush: 'sync', immediate: true },
  );
  return {
    leave: () => {
      goBack = undefined;
    },
    giveBack: (event: Event) => {
      // Whoever opened it may have given it to something else
      if (!event.defaultPrevented && goBack?.()) event.preventDefault();
    },
  };
}
