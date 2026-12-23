import { onMenuOpenChange } from '@apackdev/sdk/fe';
import { onBeforeUnmount, watch } from 'vue';

/**
 * Tells the window while something is open over it. A pane that isn't part of the page, which is drawn over whatever the
 * page opens, hides meanwhile, and a bar that moves the window lets go of the pointer.
 */
export function useReportedOpen(isOpen: () => boolean): void {
  let isReported = false;
  const report = (open: boolean) => {
    if (open === isReported) return;
    isReported = open;
    onMenuOpenChange(open);
  };
  watch(isOpen, report, { immediate: true });
  onBeforeUnmount(() => report(false));
}
