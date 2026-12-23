// What lies over this window at the moment, for a pane that is no part of its page and is drawn over all of it: a site's page
// in the browser. The pane is out of the way while something is open, and leaves the notices their corner.
import { ref, computed, watch, onBeforeUnmount, shallowRef, type Ref } from 'vue';

const openCount = ref(0);

export const isAnyMenuOpen = computed(() => openCount.value > 0);

export function onMenuOpenChange(open: boolean) {
  openCount.value = Math.max(0, openCount.value + (open ? 1 : -1));
}

export function useTrackedMenuOpen(menuOpen: Ref<boolean>) {
  watch(menuOpen, onMenuOpenChange);
  onBeforeUnmount(() => {
    if (menuOpen.value) {
      onMenuOpenChange(false);
    }
  });
}

/** What the notices take of the window's lower right corner, in pixels */
export interface NoticesCorner {
  readonly width: number;
  readonly height: number;
}

const corner = shallowRef<NoticesCorner>();

/** The corner that is the notices' at the moment, while there are any */
export const noticesCorner = computed(() => corner.value);

/** @internal The shell draws the notices, and says what they take */
export function _setNoticesCorner(now: NoticesCorner | undefined): void {
  corner.value = now;
}
