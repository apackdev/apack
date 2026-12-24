// The pages that a text can refer to, wherever it is written: in a chat, a prompt or another page.
import { computed } from 'vue';
import type { ReferenceItem } from '@apackdev/sdk/fe/references';
import { useFeature } from '#generated/fe.ts';
import { PAGE_REFERENCE } from '../entities.ts';
import { titleOf } from '../tree.ts';

export default function useItems() {
  const pages = useFeature('pages').view.references();
  return computed((): ReferenceItem[] =>
    (pages.data ?? []).map((page) => ({ id: page.id, shortCode: page.shortCode ?? page.id, label: titleOf(page), type: PAGE_REFERENCE })),
  );
}
