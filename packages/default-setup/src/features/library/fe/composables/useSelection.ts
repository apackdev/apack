import { ref, computed } from 'vue';
import type { LibraryItem } from '#generated/types.ts';

export function useSelection(
  items: () => LibraryItem[],
  selectedItems: () => string[],
  emit: (event: 'SELECT_ITEMS', payload: { itemIds: string[] }) => void,
) {
  const shiftAnchorId = ref<string | null>(null);
  const lastSelectedItemId = ref<string | null>(null);

  const allItemsSelected = computed(() => {
    const itemsList = items();
    return itemsList.length > 0 && itemsList.every((item) => selectedItems().includes(item.id));
  });

  function selectItem(item: LibraryItem, sortedItems: LibraryItem[], event: MouseEvent) {
    if (event.shiftKey && shiftAnchorId.value) {
      // Range select
      const anchorIndex = sortedItems.findIndex((i) => i.id === shiftAnchorId.value);
      const clickedIndex = sortedItems.findIndex((i) => i.id === item.id);

      if (anchorIndex !== -1 && clickedIndex !== -1) {
        const start = Math.min(anchorIndex, clickedIndex);
        const end = Math.max(anchorIndex, clickedIndex);
        const rangeIds = sortedItems.slice(start, end + 1).map((i) => i.id);
        const newSelection = Array.from(new Set([...selectedItems(), ...rangeIds]));
        emit('SELECT_ITEMS', { itemIds: newSelection });
      }
    } else if (event.metaKey || event.ctrlKey) {
      // Multi-select toggle
      const current = selectedItems();
      const newSelection = current.includes(item.id) ? current.filter((id) => id !== item.id) : [...current, item.id];
      emit('SELECT_ITEMS', { itemIds: newSelection });

      if (newSelection.length !== 1) {
        lastSelectedItemId.value = null;
      }
      shiftAnchorId.value = item.id;
    } else {
      // Single click without modifiers
      const current = selectedItems();
      if (current.includes(item.id)) {
        // Clicking on selected item - deselect it if it's the only one, or deselect all and select only this one
        if (current.length === 1) {
          // Deselect the only selected item
          emit('SELECT_ITEMS', { itemIds: [] });
          lastSelectedItemId.value = null;
          shiftAnchorId.value = null;
        } else {
          // Multiple items selected - deselect all others and keep only this one
          emit('SELECT_ITEMS', { itemIds: [item.id] });
          lastSelectedItemId.value = item.id;
          shiftAnchorId.value = item.id;
        }
      } else {
        // Clicking on unselected item - select only this one
        emit('SELECT_ITEMS', { itemIds: [item.id] });
        lastSelectedItemId.value = item.id;
        shiftAnchorId.value = item.id;
      }
    }
  }

  /** Selects one item, which a range then starts from */
  function selectOnly(id: string) {
    emit('SELECT_ITEMS', { itemIds: [id] });
    lastSelectedItemId.value = id;
    shiftAnchorId.value = id;
  }

  /** Selects from where the selection started to this item, which comes last, as the one the keys go on from */
  function selectTo(id: string, sortedItems: LibraryItem[]) {
    const ids: string[] = sortedItems.map((item) => item.id);
    // An anchor that is no longer selected is that of a selection since taken back or made in another way
    const isAnchored = shiftAnchorId.value !== null && selectedItems().includes(shiftAnchorId.value);
    const anchor = isAnchored ? shiftAnchorId.value : selectedItems().at(-1);
    const from = anchor ? ids.indexOf(anchor) : -1;
    const to = ids.indexOf(id);
    if (!anchor || from === -1) return selectOnly(id);
    shiftAnchorId.value = anchor;
    emit('SELECT_ITEMS', { itemIds: from <= to ? ids.slice(from, to + 1) : ids.slice(to, from + 1).reverse() });
  }

  function toggleSelectAll() {
    if (allItemsSelected.value) {
      emit('SELECT_ITEMS', { itemIds: [] });
    } else {
      emit('SELECT_ITEMS', { itemIds: items().map((item) => item.id) });
    }
  }

  function clearSelection() {
    emit('SELECT_ITEMS', { itemIds: [] });
    shiftAnchorId.value = null;
    lastSelectedItemId.value = null;
  }

  return {
    lastSelectedItemId,
    allItemsSelected,
    selectItem,
    selectOnly,
    selectTo,
    toggleSelectAll,
    clearSelection,
  };
}
