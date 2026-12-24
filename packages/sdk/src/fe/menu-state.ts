// What lies over this window at the moment, for a pane that is no part of its page and is drawn over all of it: a site's page
// in the browser. The pane is out of the way while something is open, and leaves the notices their corner.
import { ref, computed, watch, onBeforeUnmount, shallowRef, type WatchSource } from 'vue';

const openCount = ref(0);

export const isAnyMenuOpen = computed(() => openCount.value > 0);

export function onMenuOpenChange(open: boolean) {
  openCount.value = Math.max(0, openCount.value + (open ? 1 : -1));
}

/**
 * Tells the window while what this component opens over it is open. It takes back what it told and nothing else, so that a
 * component which goes in the moment its menu closes or opens, as a row does whose menu deletes it, leaves nothing behind.
 */
export function useTrackedMenuOpen(isOpen: WatchSource<boolean>): void {
  let isTold = false;
  const tell = (open: boolean) => {
    if (open === isTold) return;
    isTold = open;
    onMenuOpenChange(open);
  };
  watch(isOpen, tell, { immediate: true });
  onBeforeUnmount(() => tell(false));
}

/**
 * Gives the focus to what a person went to, once it is drawn and can take it. What they opened over the window meanwhile
 * keeps it: a popover closes when something else takes the focus.
 */
export function focusUnlessCovered(focus: () => void): void {
  if (!isAnyMenuOpen.value) focus();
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
