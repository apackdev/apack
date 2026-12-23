import { computed } from 'vue';
import { useFeature } from '#generated/fe.ts';
import type { ReferenceItem } from '@apackdev/sdk/fe/references';

/** Every thread a reference can name, from the threads feature's list view, kept current by the backend */
const useItems = () => {
  const list = useFeature('threads').view.list();
  return computed((): ReferenceItem[] =>
    (list.data ?? []).map((t) => ({
      id: t.id,
      shortCode: t.shortCode || t.id,
      label: t.topic || t.shortCode || t.id,
      type: 'thread' as const,
    })),
  );
};

export default useItems;
