<template>
  <ContextMenu ref="contextMenu" :items="menuOf" :label="label" @open="menuGroupId = groupAt($event)?.id">
    <div ref="strip" role="presentation" class="flex min-w-0 flex-col bg-base" @keydown="onKey">
      <div v-for="row in rows" :key="String(row.isPinned)" class="flex min-w-0 items-stretch border-b border-line">
        <div
          role="presentation"
          class="scrollbar-none flex min-w-0 flex-1 items-stretch overflow-x-auto"
          data-strip-row
          @wheel="scrollAlong"
          @dragstart="startDrag"
          @dragover="dragOver($event, row)"
          @dragleave="dragLeave"
          @drop="putDown"
          @dragend="endDrag"
        >
          <template v-for="run in row.runs" :key="run.group?.id ?? run.tabs[0].id">
            <TabGroupLabel
              v-if="run.group"
              :group="run.group"
              :tag="tagOf(run.group)"
              :count="run.tabs.length"
              :is-reached="reached === groupKey(run.group.id)"
              :is-draggable="movable"
              :is-dragged="dragged?.isGroup === true && dragged.id === run.group.id"
              :mark="markOfGroup(run.group.id)"
              @fold="emit('change-group', run.group.id, { isCollapsed: !run.group.isCollapsed })"
              @menu="openGroupMenu(run.group.id)"
            />
            <div v-if="!run.group?.isCollapsed" role="tablist" :aria-label="run.group?.name ?? label" class="flex items-stretch">
              <TabItem
                v-for="tab in run.tabs"
                :key="tab.id"
                :tab="tab"
                :is-active="tab.id === active"
                :is-reached="reached === tab.id"
                :is-renaming="tab.id === renamingId"
                :is-draggable="movable"
                :is-dragged="dragged?.isGroup === false && dragged.id === tab.id"
                :tag="run.group && tagOf(run.group)"
                :mark="markOfTab(tab.id)"
                :shortcuts="movable ? `Delete ${moveShortcuts}` : 'Delete'"
                @click="emit('select', tab.id)"
                @dblclick="pressTwice(tab)"
                @mousedown.middle.prevent
                @auxclick="$event.button === 1 && !tab.isPinned && close([tab.id])"
                @close="close([tab.id])"
                @unpin="emit('move', { ...moveInPlace(tab), isPinned: false })"
                @rename="emit('rename', tab.id, $event)"
                @renamed="endRename(tab.id, $event)"
              >
                <template v-if="$slots.icon" #icon="scope"><slot name="icon" v-bind="scope" /></template>
                <template v-if="$slots.after" #after="scope"><slot name="after" v-bind="scope" /></template>
              </TabItem>
            </div>
          </template>
          <span v-if="target && 'end' in target && targetRow === row.isPinned" class="w-0.5 shrink-0 bg-accent" aria-hidden="true" />
        </div>
        <Menu v-if="overflowing.has(row.isPinned)" :items="() => allOf(row)" align="end">
          <IconButton :icon="ChevronDown" label="All tabs" size="sm" class="mx-1 self-center" />
        </Menu>
        <div v-if="!row.isPinned && (addLabel || $slots.end)" class="flex shrink-0 items-center gap-1 px-1">
          <IconButton v-if="addLabel" :icon="Plus" :label="addLabel" :shortcut="addShortcut" size="sm" @click="emit('add')" />
          <slot name="end" />
        </div>
      </div>
      <div
        v-if="!rows.some((row) => !row.isPinned) && (addLabel || $slots.end)"
        class="flex h-8 items-center justify-end gap-1 border-b border-line px-1"
      >
        <IconButton v-if="addLabel" :icon="Plus" :label="addLabel" :shortcut="addShortcut" size="sm" @click="emit('add')" />
        <slot name="end" />
      </div>
    </div>
    <template #group-name>
      <RenameField
        v-if="menuGroup"
        :name="menuGroup.name"
        label="Group name"
        class="w-full"
        @rename="emit('change-group', menuGroup.id, { name: $event })"
        @end="$event && contextMenu?.close()"
      />
    </template>
  </ContextMenu>
</template>

<script lang="ts">
export { moveTab, type StripGroup, type StripTab, type TabMove } from './internal/tab-rows.ts';
</script>

<script setup lang="ts">
import { computed, h, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { ALL_COLORS } from '@apackdev/sdk/fe';
import type { Shortcut } from '@apackdev/sdk/utils/pure';
import { ChevronDown, FolderMinus, FolderPlus, Palette, PencilLine, Pin, PinOff, Plus, Ungroup, X } from 'lucide-vue-next';
import { placeIn, useMoveKeys } from '../composables/useMoveKeys.ts';
import type { TagNumber } from './Badge.vue';
import ContextMenu from './ContextMenu.vue';
import IconButton from './IconButton.vue';
import Menu from './Menu.vue';
import type { MenuItem } from './internal/menu-items.ts';
import RenameField from './RenameField.vue';
import TabGroupLabel from './internal/TabGroupLabel.vue';
import TabItem from './internal/TabItem.vue';
import {
  moveTo,
  stepTab,
  tabRows,
  type StripGroup,
  type StripTab,
  type TabMove,
  type TabRow,
  type TabRun,
  type TabTarget,
} from './internal/tab-rows.ts';

const props = withDefaults(
  defineProps<{
    /** What its tabs are, for a screen reader: `Open files` */
    label: string;
    /** In the order they are drawn, a group where the first of its tabs is */
    tabs: readonly StripTab[];
    /** The id of the one that is shown */
    active: string | undefined;
    /** The groups there are. With none given, tabs can't be put in one */
    groups?: readonly StripGroup[];
    /** Lets tabs be dragged, and moved with Alt and the arrow keys */
    movable?: boolean;
    /** Lets tabs be pinned to a row of their own */
    pinnable?: boolean;
    /** Lets these tabs be given another name, with F2 or from their menu */
    renamable?: boolean | ((tab: StripTab) => boolean);
    /** What else the menu of a tab offers */
    menu?: (tab: StripTab) => readonly MenuItem[];
    /** Draws a button at the end that `add`s a tab, with this for its name */
    addLabel?: string;
    /** The keys of the command that adds one, for that button to say */
    addShortcut?: Shortcut;
    /** Those of the command that closes the tab that is shown, for its menu to say */
    closeShortcut?: Shortcut;
  }>(),
  { groups: undefined, menu: undefined, addLabel: undefined, addShortcut: undefined, closeShortcut: undefined },
);

const emit = defineEmits<{
  'select': [id: string];
  /** Several from a menu: all of a group, all but one */
  'close': [ids: string[]];
  /** A preview was pressed twice, or is to stay for another reason */
  'keep': [id: string];
  'rename': [id: string, name: string];
  /** Goes to `moveTab` for the tabs as they are then. It pins and unpins too, and puts a tab in a group and out of it */
  'move': [move: TabMove];
  /** A group is to be made, with this tab in it. Its menu opens once it is there, for it to be named */
  'new-group': [tabId: string];
  'change-group': [id: string, change: Partial<Omit<StripGroup, 'id'>>];
  /** Its tabs stay, in no group */
  'ungroup': [id: string];
  'add': [];
  /** A tab is being dragged: for adding to `event.dataTransfer` what another place can take it as */
  'drag': [event: DragEvent, id: string];
}>();

defineSlots<{
  /** In place of a tab's icon, for one that isn't a component: the picture of a site */
  icon?(scope: { tab: StripTab }): unknown;
  after?(scope: { tab: StripTab }): unknown;
  /** At the end of the row, beside the button that adds a tab */
  end?(): unknown;
}>();

const strip = useTemplateRef<HTMLElement>('strip');
const contextMenu = useTemplateRef<InstanceType<typeof ContextMenu>>('contextMenu');

const rows = computed(() => tabRows(props.tabs, props.groups ?? []));
const tagOf = (group: StripGroup) => (ALL_COLORS.indexOf(group.color) + 1) as TagNumber;
const tabOf = (id: string) => props.tabs.find((tab) => tab.id === id);

// Tab goes to one thing in the strip, the tab shown or the one the arrows were last on, and the arrows to the others
const groupKey = (id: string) => `group:${id}`;
const stops = computed(() =>
  rows.value.flatMap((row) =>
    row.runs.flatMap(({ group, tabs }) => [
      ...(group ? [groupKey(group.id)] : []),
      ...(group?.isCollapsed ? [] : tabs.map((tab) => tab.id)),
    ]),
  ),
);
const last = ref<string>();
const reached = computed(() => [last.value, props.active].find((key) => key !== undefined && stops.value.includes(key)) ?? stops.value[0]);
watch(
  () => props.active,
  () => {
    last.value = undefined;
  },
);

const elementOf = (key: string | undefined) => {
  if (key === undefined) return null;
  const group = key.startsWith('group:') ? key.slice('group:'.length) : undefined;
  return strip.value?.querySelector<HTMLElement>(
    group === undefined ? `[data-tab="${CSS.escape(key)}"]` : `[data-group="${CSS.escape(group)}"] button`,
  );
};

function focusOn(key: string | undefined) {
  if (key === undefined) return;
  last.value = key;
  void nextTick(() => elementOf(key)?.focus());
}

function onKey(event: KeyboardEvent) {
  const element = event.target as HTMLElement;
  const id = element.dataset.tab;
  const group = element.closest<HTMLElement>('[data-group]')?.dataset.group;
  if ((id === undefined && group === undefined) || event.isComposing || !act(event, id, id ?? groupKey(group ?? ''))) return;
  event.preventDefault();
  event.stopPropagation();
}

/** Does what a key asks for, and answers whether it asked for anything */
function act(event: KeyboardEvent, id: string | undefined, key: string): boolean {
  const at = stops.value.indexOf(key);
  const along = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  if (event.metaKey || event.ctrlKey) return false;
  if (event.altKey) {
    if (id !== undefined && props.movable) onMoveKey(event, id);
    return false;
  }
  if (along !== undefined) focusOn(stops.value[at + along]);
  else if (event.key === 'Home') focusOn(stops.value[0]);
  else if (event.key === 'End') focusOn(stops.value.at(-1));
  else if (id === undefined) return false;
  else if (event.key === 'Enter' || event.key === ' ') emit('select', id);
  else if (event.key === 'F2' && canRename(tabOf(id))) renamingId.value = id;
  else if ((event.key === 'Delete' || event.key === 'Backspace') && !event.repeat) close([id]);
  else return false;
  return true;
}

function step(id: string, by: 1 | -1): boolean {
  const move = stepTab(rows.value, id, by);
  if (!move) return false;
  emit('move', move);
  last.value = id;
  return true;
}

/** Where a tab is, as it is said once a key has moved it there: among those of its group, else of its row */
function placeOf(id: string): string | undefined {
  const holds = ({ tabs }: Pick<TabRun, 'tabs'>) => tabs.some((tab) => tab.id === id);
  const runs = rows.value.map((row) => row.runs).find((others) => others.some(holds)) ?? [];
  const group = runs.find(holds)?.group;
  const among = runs.filter((run) => !group || run.group === group).flatMap((run) => run.tabs.map((tab) => tab.id));
  const place = placeIn(among, id);
  return group ? `${place} in ${group.name}` : place;
}

const { onMoveKey, shortcuts: moveShortcuts } = useMoveKeys<string>({
  moves: { ArrowLeft: (id) => step(id, -1), ArrowRight: (id) => step(id, 1) },
  placeOf,
  nameOf: (id) => tabOf(id)?.name ?? '',
  controlOf: elementOf,
});

const close = (ids: string[]) => emit('close', ids);

// What has the focus can go: a tab that was closed, by a key or from its menu, perhaps once its owner had asked about it, or
// one that a group folds away. The focus goes on to the nearest that stays. Before the strip is drawn anew, it still has it.
// Not from the button on a tab, which the pointer leaves it on: what is shown next takes the keys then, as the owner sees fit
watch(stops, (now, before) => {
  const held = before.find((key) => elementOf(key) === document.activeElement);
  if (held === undefined || now.includes(held)) return;
  const at = before.indexOf(held);
  const beside = [...before.slice(at + 1), ...before.slice(0, at).reverse()].find((key) => now.includes(key));
  void nextTick(() => {
    if (document.activeElement === document.body) focusOn(beside);
  });
});

const renamingId = ref<string>();
const canRename = (tab: StripTab | undefined) =>
  tab !== undefined && (typeof props.renamable === 'function' ? props.renamable(tab) : props.renamable);

function endRename(id: string, byKey: boolean) {
  renamingId.value = undefined;
  if (byKey) focusOn(id);
}

function pressTwice(tab: StripTab) {
  if (tab.isPreview) emit('keep', tab.id);
  else if (canRename(tab)) renamingId.value = tab.id;
}

/** A tab where it is, for a move that changes one thing about it */
function moveInPlace(tab: StripTab): TabMove {
  const next = props.tabs[props.tabs.indexOf(tab) + 1];
  return { id: tab.id, isGroup: false, before: next?.id, group: tab.group, isPinned: tab.isPinned === true };
}

// The menu of a group holds a field with its name, which it is drawn with
const menuGroupId = ref<string>();
const menuGroup = computed(() => props.groups?.find((group) => group.id === menuGroupId.value));

function groupAt(element: Element): StripGroup | undefined {
  const id = element.closest<HTMLElement>('[data-group]')?.dataset.group;
  return props.groups?.find((group) => group.id === id);
}

function menuOf(clicked: Element): readonly MenuItem[] {
  const group = groupAt(clicked);
  if (group) return groupItems(group);
  const tab = tabOf(clicked.closest<HTMLElement>('[data-tab]')?.dataset.tab ?? '');
  return tab ? tabItems(tab) : [];
}

const swatch = (tag: number) => () => h('span', { class: 'h-3 w-3 rounded-full', style: { background: `rgb(var(--tag-${tag}))` } });

function groupItems(group: StripGroup): MenuItem[] {
  const ids = props.tabs.filter((tab) => tab.group === group.id).map((tab) => tab.id);
  const change = (values: Partial<Omit<StripGroup, 'id'>>) => () => emit('change-group', group.id, values);
  return [
    { slot: 'group-name' },
    { separator: true },
    ...(props.pinnable
      ? [
          {
            label: group.isPinned ? 'Unpin group' : 'Pin group',
            icon: group.isPinned ? PinOff : Pin,
            run: change({ isPinned: !group.isPinned }),
          },
        ]
      : []),
    {
      label: 'Color',
      icon: Palette,
      items: ALL_COLORS.map((color, index) => ({
        label: color[0].toUpperCase() + color.slice(1),
        icon: swatch(index + 1),
        checked: group.color === color,
        run: change({ color }),
      })),
    },
    { label: 'Ungroup', icon: Ungroup, run: () => emit('ungroup', group.id) },
    { separator: true },
    { label: 'Close group', icon: X, danger: true, run: () => close(ids) },
  ];
}

function tabItems(tab: StripTab): MenuItem[] {
  const others = props.tabs.filter((other) => other.id !== tab.id && !other.isPinned).map((other) => other.id);
  const own: MenuItem[] = [];
  if (tab.isPreview) own.push({ label: 'Keep open', icon: Pin, run: () => emit('keep', tab.id) });
  if (canRename(tab)) own.push({ label: 'Rename', icon: PencilLine, run: () => (renamingId.value = tab.id) });
  if (props.pinnable && !tab.group) {
    own.push({
      label: tab.isPinned ? 'Unpin' : 'Pin',
      icon: tab.isPinned ? PinOff : Pin,
      run: () => emit('move', { ...moveInPlace(tab), before: undefined, isPinned: !tab.isPinned }),
    });
  }
  if (props.groups) {
    const into = props.groups.map((group) => ({
      label: group.name,
      icon: swatch(tagOf(group)),
      checked: group.id === tab.group,
      run: () => emit('move', { ...moveInPlace(tab), before: undefined, group: group.id, isPinned: group.isPinned === true }),
    }));
    const create = { label: 'New group', icon: Plus, run: () => startGroup(tab.id) };
    own.push({ label: 'Add to group', icon: FolderPlus, items: into.length > 0 ? [create, { separator: true }, ...into] : [create] });
    if (tab.group) own.push({ label: 'Remove from group', icon: FolderMinus, run: () => emit('move', leaveGroup(tab)) });
  }
  const more = props.menu?.(tab) ?? [];
  return [
    ...own,
    ...(own.length > 0 && more.length > 0 ? [{ separator: true } as const] : []),
    ...more,
    ...(own.length > 0 || more.length > 0 ? [{ separator: true } as const] : []),
    { label: 'Close', icon: X, shortcut: tab.id === props.active ? props.closeShortcut : undefined, run: () => close([tab.id]) },
    { label: 'Close others', disabled: others.length === 0, run: () => close(others) },
  ];
}

/** Out of its group it stands right after it */
function leaveGroup(tab: StripTab): TabMove {
  const row = rows.value.find(({ runs }) => runs.some((run) => run.tabs.includes(tab)));
  const at = row?.runs.findIndex((run) => run.tabs.includes(tab)) ?? -1;
  return { ...moveInPlace(tab), group: undefined, before: row?.runs[at + 1]?.tabs[0].id };
}

const allOf = (row: TabRow): MenuItem[] =>
  row.runs.flatMap(({ group, tabs }): MenuItem[] => [
    ...(group ? [{ heading: group.name }] : []),
    ...tabs.map((tab) => ({ label: tab.name, icon: tab.icon, checked: tab.id === props.active, run: () => emit('select', tab.id) })),
  ]);

// The group a menu asked for, once whoever holds the groups has made it, is to be named
let isStarting = false;
function startGroup(tabId: string) {
  isStarting = true;
  emit('new-group', tabId);
}
watch(
  () => props.groups?.map((group) => group.id) ?? [],
  (ids, before) => {
    const made = ids.find((id) => !before.includes(id));
    if (!isStarting || made === undefined) return;
    isStarting = false;
    void nextTick(() => openGroupMenu(made));
  },
);

function openGroupMenu(id: string) {
  const element = strip.value?.querySelector(`[data-group="${CSS.escape(id)}"]`);
  if (element) contextMenu.value?.openOn(element);
}

const dragged = shallowRef<{ id: string; isGroup: boolean }>();
const target = shallowRef<TabTarget>();
const targetRow = ref<boolean>();
const markOfTab = (id: string) => (target.value && 'tab' in target.value && target.value.tab === id ? target.value.half : undefined);
const markOfGroup = (id: string) => (target.value && 'group' in target.value && target.value.group === id ? target.value.half : undefined);

function startDrag(event: DragEvent) {
  const element = event.target as HTMLElement;
  const { tab, group } = element.dataset;
  if (tab === undefined && group === undefined) return;
  dragged.value = { id: tab ?? group ?? '', isGroup: tab === undefined };
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copyMove';
  if (tab !== undefined) emit('drag', event, tab);
}

function targetAt(event: DragEvent): TabTarget {
  const element = event.target as Element;
  const half = (box: Element, front: number) => {
    const { left, width } = box.getBoundingClientRect();
    return event.clientX - left < width * front;
  };
  const tab = element.closest<HTMLElement>('[data-tab]');
  if (tab?.dataset.tab !== undefined) return { tab: tab.dataset.tab, half: half(tab, 0.5) ? 'before' : 'after' };
  const label = element.closest<HTMLElement>('[data-group]');
  if (label?.dataset.group !== undefined) return { group: label.dataset.group, half: half(label, 0.3) ? 'before' : 'inside' };
  return { end: true };
}

function dragOver(event: DragEvent, row: TabRow) {
  if (!dragged.value || !event.dataTransfer) return;
  event.preventDefault();
  const at = targetAt(event);
  const canGo = moveTo(row, dragged.value, at) !== undefined;
  event.dataTransfer.dropEffect = canGo ? 'move' : 'none';
  target.value = canGo ? at : undefined;
  targetRow.value = row.isPinned;
  holdOver(canGo && !dragged.value.isGroup && 'group' in at && at.half === 'inside' ? at.group : undefined);
}

let held: { group: string; opening: ReturnType<typeof setTimeout> } | undefined;
/** Held over a folded group, it opens, so that the tab can be put further along in it */
function holdOver(group: string | undefined) {
  if (group === held?.group) return;
  clearTimeout(held?.opening);
  held = undefined;
  if (group === undefined || !props.groups?.find(({ id }) => id === group)?.isCollapsed) return;
  held = { group, opening: setTimeout(() => emit('change-group', group, { isCollapsed: false }), 600) };
}

function dragLeave(event: DragEvent) {
  if ((event.currentTarget as Element).contains(event.relatedTarget as Node | null)) return;
  target.value = undefined;
  holdOver(undefined);
}

function putDown(event: DragEvent) {
  const row = rows.value.find((other) => other.isPinned === targetRow.value);
  const move = row && dragged.value && target.value && moveTo(row, dragged.value, target.value);
  if (move) {
    event.preventDefault();
    event.stopPropagation();
    emit('move', move);
  }
  endDrag();
}

function endDrag() {
  dragged.value = undefined;
  target.value = undefined;
  holdOver(undefined);
}
onBeforeUnmount(endDrag);

/** The rows with more tabs than they have room for, by whether they are the pinned one */
const overflowing = shallowRef<ReadonlySet<boolean>>(new Set());
const scrollers = () => Array.from(strip.value?.querySelectorAll<HTMLElement>('[data-strip-row]') ?? []);

function measure() {
  const full = scrollers().flatMap((element, index) => (element.scrollWidth > element.clientWidth + 1 ? [rows.value[index].isPinned] : []));
  overflowing.value = new Set(full);
}

const sizes = new ResizeObserver(measure);
onMounted(() => {
  if (strip.value) sizes.observe(strip.value);
});
onBeforeUnmount(() => sizes.disconnect());
watch(rows, measure, { flush: 'post' });

const showActive = () => elementOf(props.active)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
onMounted(showActive);
watch(() => props.active, showActive, { flush: 'post' });

/** A wheel that only turns one way goes along the tabs, which have no other way to go */
function scrollAlong(event: WheelEvent) {
  const scroller = event.currentTarget as HTMLElement;
  if (Math.abs(event.deltaX) > Math.abs(event.deltaY) || scroller.scrollWidth <= scroller.clientWidth) return;
  event.preventDefault();
  scroller.scrollLeft += event.deltaY;
}
</script>
