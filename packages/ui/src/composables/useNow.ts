import { ref, watch, type Ref } from 'vue';

/**
 * The time, read again every so many milliseconds while something shows it, so that how long ago a thing was goes on by
 * itself: `formatRelativeTime(at, now)`.
 */
export function useNow(every: () => number = () => 30_000): Readonly<Ref<number>> {
  const now = ref(Date.now());
  const read = () => {
    now.value = Date.now();
  };
  watch(
    every,
    (milliseconds, _before, onCleanup) => {
      read();
      const timer = setInterval(read, milliseconds);
      onCleanup(() => clearInterval(timer));
    },
    { immediate: true },
  );
  return now;
}
