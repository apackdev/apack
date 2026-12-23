import { computed } from 'vue';
import { useFeature } from '#generated/fe.ts';
import type { ReferenceItem } from '@apackdev/sdk/fe/references';

/** Every thread a reference can name, the newest first, kept current by the backend */
const useItems = () => {
  const list = useFeature('threads').view.threads(() => ({ filter: { archived: false }, order: 'created' }));
  return computed((): ReferenceItem[] =>
    (list.data?.threads ?? []).map(({ id, shortCode, topic }) => ({ id, shortCode, label: topic || shortCode, type: 'thread' })),
  );
};

export default useItems;
