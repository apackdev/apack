import { ref, watch, type Ref } from 'vue';
import { placeIn, stepIn, useMoveKeys } from './useMoveKeys.ts';
import { tabContext, type DraggableTab, type DropGroup } from './useTabDragDrop.ts';

export interface UseTabKeysOptions {
  tabs: Readonly<Ref<readonly DraggableTab[]>>;
  tabGroups: Readonly<Ref<readonly Pick<DropGroup, 'id' | 'isPinned'>[]>>;
  /** The element the tabs are in, each with its `data-tab-id` and, on the button that selects it, `data-tab-name` */
  bar: Readonly<Ref<HTMLElement | null>>;
  nameOf: (tabId: string) => string;
  /** Moves the tab at `fromIndex` of `tabs` to `toIndex`. A bar whose tabs aren't reordered has none */
  onReorder?: (fromIndex: number, toIndex: number) => void;
  /** Closes a tab. It answers false for one that isn't closed this way */
  onClose: (tabId: string) => boolean | void;
}

/**
 * Keys for the tab the focus is in, for what a mouse does by dragging it and with its middle button: Alt with the left
 * or right arrow moves it among the tabs beside it, in its group or its row, and Delete or Backspace closes it, after
 * which the tab beside it has the focus. `onTabKey` goes on the tab's element.
 */
export function useTabKeys({ tabs, tabGroups, bar, nameOf, onReorder, onClose }: UseTabKeysOptions) {
  const beside = (id: string) => {
    const context = (tab: DraggableTab) => tabContext(tab, tabGroups.value);
    const own = tabs.value.find((tab) => tab.id === id);
    return own ? tabs.value.filter((tab) => context(tab) === context(own)).map((tab) => tab.id) : [];
  };
  const controlOf = (id: string) => bar.value?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(id)}"] [data-tab-name]`);

  const step = (id: string, by: number) => {
    const list = beside(id);
    const to = stepIn(list, id, by);
    if (to === undefined) return false;
    const indexOf = (tabId: string) => tabs.value.findIndex((tab) => tab.id === tabId);
    onReorder?.(indexOf(id), indexOf(list[to]));
  };
  const { onMoveKey, shortcuts } = useMoveKeys<string>({
    moves: onReorder ? { ArrowLeft: (id) => step(id, -1), ArrowRight: (id) => step(id, 1) } : {},
    placeOf: (id) => placeIn(beside(id), id),
    nameOf,
    controlOf,
  });

  /** The tab being closed, and the others as they stand from it, the nearest first and those after it before those ahead */
  const closing = ref<{ id: string; others: string[] }>();

  function onTabKey(event: KeyboardEvent, id: string) {
    const plain = !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
    if ((event.key !== 'Delete' && event.key !== 'Backspace') || !plain || event.target instanceof HTMLInputElement)
      return onMoveKey(event, id);
    event.preventDefault();
    // A key held down closes the one tab it was pressed on, not those the focus goes on to
    if (event.repeat) return;
    const shown = [...(bar.value?.querySelectorAll<HTMLElement>('[data-tab-id]') ?? [])].map((tab) => tab.dataset.tabId!);
    const at = shown.indexOf(id);
    if (onClose(id) !== false) closing.value = { id, others: [...shown.slice(at + 1), ...shown.slice(0, at).reverse()] };
  }

  // A tab with unsaved changes is closed once the user has said so, if at all
  watch(
    () => closing.value && !tabs.value.some((tab) => tab.id === closing.value?.id),
    (closed) => {
      if (!closed) return;
      const next = closing.value?.others.map(controlOf).find((control) => control);
      closing.value = undefined;
      if (document.activeElement === document.body) next?.focus();
    },
    { flush: 'post' },
  );

  /** For `aria-keyshortcuts` on the button that selects a tab */
  const tabShortcuts = [shortcuts, 'Delete'].filter(Boolean).join(' ');

  return { onTabKey, tabShortcuts };
}
