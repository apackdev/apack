import { computed } from 'vue';
import { useFeature } from '#generated/fe.ts';
import type { ReferenceItem } from '@apackdev/sdk/fe/references';

/** Every document and folder a reference can name, from the library's index view, kept current by the backend */
const useItems = () => {
  const view = useFeature('library').view.index();
  return computed((): ReferenceItem[] => {
    const index = view.data ?? { documents: [], folders: [] };

    const docItems: ReferenceItem[] = index.documents.map((d) => ({
      id: d.id,
      shortCode: d.shortCode || d.id,
      label: d.name || d.shortCode || d.id,
      type: 'document' as const,
    }));

    const folderItems: ReferenceItem[] = index.folders.map((f) => ({
      id: f.id,
      shortCode: f.id,
      label: f.name || f.id,
      type: 'folder' as const,
    }));

    return [...folderItems, ...docItems];
  });
};

export default useItems;
