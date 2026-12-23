import { computed, ref, useId, watch, type Ref } from 'vue';

/**
 * The keys of a search input with suggestions listed under it: the arrows walk the list, Enter takes the suggestion
 * they are on and Escape puts the list away. The input keeps the focus and names that suggestion's element with
 * `activeId`, so each suggestion's id is `optionId` of its index.
 */
export function useSuggestionKeys<T>(suggestions: Readonly<Ref<readonly T[]>>, isOpen: Ref<boolean>, select: (suggestion: T) => void) {
  const listId = useId();
  const activeIndex = ref(-1);
  const isShown = computed(() => isOpen.value && suggestions.value.length > 0);
  const activeId = computed(() => (isShown.value && activeIndex.value >= 0 ? optionId(activeIndex.value) : undefined));

  watch(suggestions, () => {
    activeIndex.value = -1;
  });

  function optionId(index: number): string {
    return `${listId}-${index}`;
  }

  function onKeydown(event: KeyboardEvent) {
    if (!isShown.value) return;
    const count = suggestions.value.length;

    if (event.key === 'ArrowDown') activeIndex.value = Math.min(activeIndex.value + 1, count - 1);
    else if (event.key === 'ArrowUp') activeIndex.value = Math.max(activeIndex.value - 1, -1);
    else if (event.key === 'Enter' && activeIndex.value >= 0) select(suggestions.value[activeIndex.value]);
    else if (event.key === 'Escape') isOpen.value = false;
    else return;
    event.preventDefault();
  }

  return { listId, optionId, activeIndex, activeId, isShown, onKeydown };
}
