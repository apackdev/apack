// The threads a list shows, live.
import { computed, ref, watch, type ComputedRef } from 'vue';
import type { ViewState } from '@apackdev/sdk/fe';
import type { ThreadListArgs, ThreadRow } from '#features/threads/be/thread-list.ts';
import { useFeature } from '#generated/fe.ts';

export interface Threads {
  readonly threads: ComputedRef<readonly ThreadRow[]>;
  /** What they are read with, which says why they could not be */
  readonly view: ViewState<unknown>;
  /** How many there are, shown or not. Nothing until they are read */
  readonly total: ComputedRef<number | undefined>;
  readonly hasMore: ComputedRef<boolean>;
  /** Shows `step` more of them */
  more(): void;
}

const NONE: readonly ThreadRow[] = [];

/** The first `step` threads of those `args` asks for, and more with each `more()`. Other arguments start from the first again */
export function useThreads(args: () => Omit<ThreadListArgs, 'limit'>, step: number): Threads {
  const limit = ref(step);
  const asked = computed(() => JSON.stringify(args()));
  watch(asked, () => (limit.value = step), { flush: 'sync' });

  const list = useFeature('threads').view.threads(() => ({ ...args(), limit: limit.value }), { keepPrevious: true });
  const threads = computed(() => list.data?.threads ?? NONE);
  const total = computed(() => list.data?.total);
  const hasMore = computed(() => (total.value ?? 0) > threads.value.length);
  return {
    view: list,
    threads,
    total,
    hasMore,
    more() {
      // While the last that were asked for are on their way, the end they will be at has not been seen
      if (hasMore.value && threads.value.length >= limit.value) limit.value += step;
    },
  };
}
