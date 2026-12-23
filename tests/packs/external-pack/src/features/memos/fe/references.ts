import { computed } from 'vue';
import type { ReferenceItem } from '@apackdev/sdk/fe/references';
import { useFeature } from '#generated/fe.ts';

const useItems = () => {
  const memos = useFeature('memos').view.all();
  return computed((): ReferenceItem[] =>
    (memos.data ?? []).map((memo) => ({ id: memo.id, label: memo.text, shortCode: memo.shortCode, type: 'memo' })),
  );
};

export default useItems;
