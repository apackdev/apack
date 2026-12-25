import { onBeforeUnmount, onMounted, watch } from 'vue';
import { useFeature } from '#generated/fe.ts';

/**
 * Says that the person looks at a run or, with none, at the list of them, so that what it told them needs them no longer: with
 * each change of what is shown, and when they come back to the window. One on screen behind another window is not looked at,
 * nor is one of which nothing is shown
 */
export function useSeen(run: () => string | undefined, shown: () => unknown): void {
  const { seen } = useFeature('flows').run;
  const look = () => {
    const id = run();
    if (document.hasFocus() && shown() !== undefined) void seen(id === undefined ? {} : { run: id });
  };
  watch(shown, look, { immediate: true });
  onMounted(() => window.addEventListener('focus', look));
  onBeforeUnmount(() => window.removeEventListener('focus', look));
}
