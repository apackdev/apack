import { computed, ref, type WritableComputedRef } from 'vue';
import { HOST } from '@apackdev/host/fe';
import { surfaceStorage } from '@apackdev/sdk/fe';

/** How large a person made a part of the page, in pixels. It is that size again at the next start */
export function usePanelSize(
  name: string,
  { initial, min, max }: { initial: number; min: number; max: number },
): WritableComputedRef<number> {
  const storage = surfaceStorage(HOST.developer);
  const size = ref(Number(storage.get(name)) || initial);
  return computed({
    get: () => size.value,
    set(wanted) {
      size.value = Math.min(Math.max(wanted, min), max);
      storage.set(name, String(size.value));
    },
  });
}
