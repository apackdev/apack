import { computed, ref, type Ref } from 'vue';

/** A tab as dragging sees it */
export interface DraggableTab {
  id: string;
  pinned?: boolean;
  groupId?: string;
}

/** A tab group as dragging sees it. `color` names a `--color-<color>` variable, which draws the drop indicator */
export interface DropGroup {
  id: string;
  color: string;
  isCollapsed: boolean;
  isPinned?: boolean;
}

export type DropSide = 'left' | 'right';

/** Where a tab is or would land: on its own in the pinned row, on its own in the main row, or in the group with this id */
export type TabContext = 'pinned' | 'ungrouped' | (string & {});

export interface UseTabDragDropOptions {
  tabs: Readonly<Ref<readonly DraggableTab[]>>;
  tabGroups: Readonly<Ref<readonly DropGroup[]>>;
  /** The row with `data-container="pinned"`, absent while nothing is pinned */
  pinnedContainer: Readonly<Ref<HTMLElement | null>>;
  mainContainer: Readonly<Ref<HTMLElement | null>>;
  onPinTab: (tabId: string) => void;
  onUnpinTab: (tabId: string) => void;
  onPinTabAt: (tabId: string, targetTabId: string, side: DropSide) => void;
  onUnpinTabAt: (tabId: string, targetTabId: string, side: DropSide) => void;
  onAddToGroup: (tabId: string, groupId: string) => void;
  onAddToGroupAt: (tabId: string, groupId: string, targetTabId: string, side: DropSide) => void;
  onRemoveFromGroup: (tabId: string) => void;
  /** Moves the tab at `fromIndex` of `tabs` to `toIndex` */
  onReorder: (fromIndex: number, toIndex: number) => void;
  /** A tab is held over a collapsed group: open it, so it can be dropped among the group's tabs */
  onExpandGroup: (groupId: string) => void;
}

/**
 * Where a tab shows: in its group while that group is there and in the tab's own row, and otherwise on its own. A group
 * can go, or change rows, without the tab: a thread's pin is stored with the thread, and its group with the window.
 */
export function tabContext(tab: DraggableTab, groups: readonly Pick<DropGroup, 'id' | 'isPinned'>[]): TabContext {
  const pinned = tab.pinned ?? false;
  const group = groups.find(({ id }) => id === tab.groupId);
  if (group && (group.isPinned ?? false) === pinned) return group.id;
  return pinned ? 'pinned' : 'ungrouped';
}

/** One row of a bar: its groups in order, each with its tabs, then the tabs on their own */
export interface TabRow<T, G> {
  groups: { group: G; tabs: T[] }[];
  tabs: T[];
}

/** A bar's two rows, with every tab once: where `tabContext` says it shows */
export function arrangeTabs<T, G extends Pick<DropGroup, 'id' | 'isPinned'> & { order: number }>(
  tabs: readonly T[],
  groups: readonly G[],
  draggable: (tab: T) => DraggableTab,
): { pinned: TabRow<T, G>; main: TabRow<T, G> } {
  const tabsIn = (context: TabContext) => tabs.filter((tab) => tabContext(draggable(tab), groups) === context);
  const row = (isPinned: boolean): TabRow<T, G> => ({
    groups: groups
      .filter((group) => (group.isPinned ?? false) === isPinned)
      .sort((a, b) => a.order - b.order)
      .map((group) => ({ group, tabs: tabsIn(group.id) })),
    tabs: tabsIn(isPinned ? 'pinned' : 'ungrouped'),
  });
  return { pinned: row(true), main: row(false) };
}

/** Where a drop would land: beside the tab at `index` of `context`, or nowhere while `index` is null */
interface DropPosition {
  index: number | null;
  side: DropSide;
  context: TabContext;
}

const tabElements = (row: HTMLElement) => [...row.querySelectorAll<HTMLElement>('.tab-item')];

const NOWHERE: DropPosition = { index: null, side: 'left', context: 'pinned' };

/**
 * Dragging the tabs of a bar with a pinned row, a main row and groups in either: reordering one, pinning or unpinning it,
 * and moving it into or out of a group.
 *
 * It reads the bar it is used on: each row has `data-container` (`pinned` or `main`), each tab the class `tab-item`
 * with `data-tab-id` and its group's `data-group-id` or its row's `data-context`, and each group's label the class
 * `group-label`.
 */
export function useTabDragDrop(options: UseTabDragDropOptions) {
  const { tabs, tabGroups, pinnedContainer, mainContainer } = options;

  const draggedId = ref<string | null>(null);
  const draggedTab = computed(() => tabs.value.find((tab) => tab.id === draggedId.value));
  const dropPosition = ref<DropPosition>(NOWHERE);
  const dragOverGroupId = ref<string | null>(null);

  const groupOf = (context: TabContext) => tabGroups.value.find((group) => group.id === context);
  const isPinnedContext = (context: TabContext) => context === 'pinned' || (groupOf(context)?.isPinned ?? false);
  const contextOf = (tab: DraggableTab) => tabContext(tab, tabGroups.value);
  const tabsIn = (context: TabContext) => tabs.value.filter((tab) => contextOf(tab) === context);

  const endDrag = () => {
    draggedId.value = null;
    dropPosition.value = NOWHERE;
    dragOverGroupId.value = null;
  };

  const dropBeside = (el: HTMLElement, side: DropSide) => {
    const context = el.dataset.groupId || el.dataset.context || 'ungrouped';
    const index = tabsIn(context).findIndex((tab) => tab.id === el.dataset.tabId);
    if (index !== -1) dropPosition.value = { index, side, context };
  };

  /**
   * Over the gap the dragged tab left between its neighbours: most of it is where the tab came from, so dropping there
   * changes nothing, and only its outer fifths mean beside a neighbour. False when the pointer isn't in that gap.
   */
  const overOwnGap = (source: DraggableTab, row: string, x: number, others: HTMLElement[]): boolean => {
    const context = contextOf(source);
    if (isPinnedContext(context) !== (row === 'pinned')) return false;

    const siblings = tabsIn(context);
    const index = siblings.findIndex((tab) => tab.id === source.id);
    const before = others.find((el) => el.dataset.tabId === siblings[index - 1]?.id);
    const after = others.find((el) => el.dataset.tabId === siblings[index + 1]?.id);
    if (!before || !after) return false;

    const left = before.getBoundingClientRect().right;
    const right = after.getBoundingClientRect().left;
    if (x < left || x > right) return false;

    const across = (x - left) / (right - left);
    if (across < 0.2) dropBeside(before, 'right');
    else if (across > 0.8) dropBeside(after, 'left');
    else dropPosition.value = { index: null, side: 'left', context };
    return true;
  };

  /** Beside the tab nearest the pointer, on the side of its middle the pointer is */
  const overTabs = (x: number, others: HTMLElement[]) => {
    const rects = others.map((el) => el.getBoundingClientRect());
    const nearest = rects.findIndex((rect, i) => x <= (rects[i + 1] ? (rect.right + rects[i + 1].left) / 2 : Infinity));
    if (nearest === -1) return;
    const { left, width } = rects[nearest];
    dropBeside(others[nearest], x < left + width / 2 ? 'left' : 'right');
  };

  /** Takes the tab out of where it is and puts it in `target`, beside a tab there when one is named */
  const moveInto = (tab: DraggableTab, target: TabContext, beside?: { id: string; side: DropSide }) => {
    // Pinning and unpinning beside a tab each take the tab out of its group too
    if (target === 'pinned') return beside ? options.onPinTabAt(tab.id, beside.id, beside.side) : options.onPinTab(tab.id);
    if (target === 'ungrouped' && beside) return options.onUnpinTabAt(tab.id, beside.id, beside.side);

    const isPinned = isPinnedContext(target);
    if (isPinned && !tab.pinned) options.onPinTab(tab.id);
    if (tab.pinned && !isPinned) options.onUnpinTab(tab.id);
    if (tab.groupId) options.onRemoveFromGroup(tab.id);
    if (target === 'ungrouped') return;
    if (beside) options.onAddToGroupAt(tab.id, target, beside.id, beside.side);
    else options.onAddToGroup(tab.id, target);
  };

  const handleDragStart = (tab: DraggableTab, event: DragEvent) => {
    draggedId.value = tab.id;
    event.dataTransfer!.effectAllowed = 'move';
    event.dataTransfer!.setData('text/plain', JSON.stringify({ id: tab.id, groupId: tab.groupId }));
  };

  const handleDragOver = (event: DragEvent) => {
    const source = draggedTab.value;
    if (!source) return;
    event.preventDefault();
    event.dataTransfer!.dropEffect = 'move';

    const row = event.currentTarget as HTMLElement;
    const container = row.dataset.container;
    // A group's label answers for itself (`handleGroupDragOver`)
    if (!container || (event.target as HTMLElement).closest('.group-label')) return;

    const others = tabElements(row).filter((el) => el.dataset.tabId !== source.id);
    if (others.length === 0) {
      // An empty row takes the tab; one holding only collapsed groups leaves the choice of group to their labels
      const hasGroups = row.querySelector('.group-label') !== null;
      dropPosition.value = { index: hasGroups ? null : 0, side: 'left', context: container === 'pinned' ? 'pinned' : 'ungrouped' };
      return;
    }
    if (!overOwnGap(source, container, event.clientX, others)) overTabs(event.clientX, others);
  };

  const handleDrop = (event: DragEvent) => {
    const source = draggedTab.value;
    if (!source) return;
    event.preventDefault();

    const { index, side, context } = dropPosition.value;
    endDrag();
    if (index === null) return;

    const target = tabsIn(context)[index];
    if (contextOf(source) !== context) {
      moveInto(source, context, target && { id: target.id, side });
      return;
    }
    if (!target) return;
    const from = tabs.value.indexOf(source);
    const to = tabs.value.indexOf(target);
    // Taking the tab out first moves everything after it one to the left
    const insertAt = to + (side === 'right' ? 1 : 0) - (from < to ? 1 : 0);
    if (from !== insertAt) options.onReorder(from, insertAt);
  };

  const handleDragLeave = (event: DragEvent) => {
    const into = event.relatedTarget as Node | null;
    if (!pinnedContainer.value?.contains(into) && !mainContainer.value?.contains(into)) endDrag();
  };

  const handleGroupDragOver = (event: DragEvent, groupId: string) => {
    if (!draggedTab.value) return;
    event.preventDefault();
    event.dataTransfer!.dropEffect = 'move';
    dragOverGroupId.value = groupId;
    if (groupOf(groupId)?.isCollapsed) options.onExpandGroup(groupId);
  };

  const handleGroupDragLeave = (event: DragEvent, groupId: string) => {
    // Leaving a part of the label for another part of it isn't leaving it
    const into = (event.relatedTarget as Element | null)?.closest<HTMLElement>('.group-label');
    if (into?.dataset.groupId !== groupId && dragOverGroupId.value === groupId) dragOverGroupId.value = null;
  };

  const handleGroupDrop = (event: DragEvent, groupId: string) => {
    const source = draggedTab.value;
    if (!source) return;
    event.preventDefault();
    event.stopPropagation();
    endDrag();
    if (contextOf(source) !== groupId) moveInto(source, groupId);
  };

  /** The indicator's place in the row the drop would land in, in the colour of the group it would join */
  const getDropIndicatorStyle = () => {
    const { index, side, context } = dropPosition.value;
    const row = isPinnedContext(context) ? pinnedContainer.value : mainContainer.value;
    const target = index === null ? undefined : tabsIn(context)[index];
    const el = target && row && tabElements(row).find((tab) => tab.dataset.tabId === target.id);
    if (!row || !el) return {};

    const rect = el.getBoundingClientRect();
    const left = (side === 'left' ? rect.left : rect.right) - row.getBoundingClientRect().left + row.scrollLeft;
    const group = groupOf(context);
    return { left: `${left}px`, backgroundColor: group ? `var(--color-${group.color})` : 'rgb(59, 130, 246)' };
  };

  return {
    draggedTab,
    dropPosition,
    dragOverGroupId,
    isPinnedContext,
    handleDragStart,
    handleDragOver,
    handleDrop,
    handleDragEnd: endDrag,
    handleDragLeave,
    handleGroupDragOver,
    handleGroupDragLeave,
    handleGroupDrop,
    getDropIndicatorStyle,
  };
}
