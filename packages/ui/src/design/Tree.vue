<template>
  <ContextMenu ref="context" :items="menuFor" :label="label" :disabled="!menu" @open="selectForMenu">
    <!-- eslint-disable-next-line vuejs-accessibility/interactive-supports-focus -- empty, Tab goes on to what stands in place of the rows -->
    <div
      ref="tree"
      role="tree"
      :tabindex="rows.length > 0 ? 0 : -1"
      class="group/tree min-h-full outline-none"
      :aria-label="label"
      :aria-multiselectable="multiple || undefined"
      :aria-activedescendant="activeIndex === -1 ? undefined : rowId(activeIndex)"
      @click="press"
      @dblclick="keep"
      @focus="enter"
      @keydown.self="onKey"
      @dragstart="startDrag"
      @dragover="dragOver"
      @dragleave="dragLeave"
      @drop="putDown"
      @dragend="endDrag"
    >
      <TreeRow
        v-for="given in drawnRows"
        :key="given.row.node.id"
        v-memo="[...partsOf(given), $slots.icon, $slots.name, $slots.after]"
        v-bind="given"
        :validate="problemWith"
        @rename="emit('rename', given.row.node, $event)"
        @renamed="endRename(given.row.node, $event)"
      >
        <template v-if="$slots.icon" #icon="scope"><slot name="icon" v-bind="scope" /></template>
        <template v-if="$slots.name" #name="scope"><slot name="name" v-bind="scope" /></template>
        <template v-if="$slots.after" #after="scope"><slot name="after" v-bind="scope" /></template>
      </TreeRow>
      <slot v-if="rows.length === 0" name="empty" />
      <div v-if="drop && !drop.target" class="mx-1.5 h-0.5 rounded-full bg-accent" aria-hidden="true" />
    </div>
  </ContextMenu>
</template>

<script lang="ts">
export type { TreeMove, TreeNode, TreePlace } from './internal/tree-rows.ts';
</script>

<script setup lang="ts" generic="T">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, useId, useTemplateRef, watch } from 'vue';
import { announce } from '../composables/announce.ts';
import { useMoveKeys, type MoveKey } from '../composables/useMoveKeys.ts';
import ContextMenu from './ContextMenu.vue';
import type { MenuItem } from './internal/menu-items.ts';
import { dragLabel } from './internal/drag-label.ts';
import { isWithin, shownRows, stepOf, topmost, type TreeMove, type TreeNode, type TreePlace } from './internal/tree-rows.ts';
import TreeRow from './internal/TreeRow.vue';
import { useHeld } from './internal/use-held.ts';

const props = withDefaults(
  defineProps<{
    /** What it is a tree of, for a screen reader: `Files`, `Pages` */
    label: string;
    nodes: readonly TreeNode<T>[];
    /** The ids of the branches that are open; left out, the tree keeps them itself */
    expanded?: readonly string[];
    /** The ids of what is selected; left out, the tree keeps them itself */
    selection?: readonly string[];
    /** Lets several be selected: with Cmd or Ctrl one more, with Shift all up to it, with Cmd+A everything. Escape and a press beside the rows let go of them */
    multiple?: boolean;
    /** The id whose name is being edited, or `null`; left out, the tree keeps it itself */
    renaming?: string | null;
    /** Lets a name be edited where it is, with F2: every one, or those it says */
    renamable?: boolean | ((node: TreeNode<T>) => boolean);
    /** Enter edits the name, as in a list of files on a Mac, and Space opens */
    enterRenames?: boolean;
    validateName?: (node: TreeNode<T>, name: string) => string | undefined;
    /** The names are those of files, every one or those it says: a new one is typed over the old, but for its extension */
    fileNames?: boolean | ((node: TreeNode<T>) => boolean);
    /** Lets nodes be dragged to another place, and moved with Alt and the arrow keys when they are `ordered` */
    movable?: boolean;
    /** The order of siblings is the user's own, so something can be put between two of them; else only under a branch */
    ordered?: boolean;
    /** Anything in it can have others put under it, although nothing shows that it has: threads, whose own are elsewhere */
    nests?: boolean;
    /** Whether these can go there, when more than a node's own children decides it */
    canMove?: (nodes: readonly TreeNode<T>[], place: TreePlace<T>) => boolean;
    /** Takes files dragged in from outside the app, with `drop-files`: anywhere, or at the places it says */
    takesFiles?: boolean | ((place: TreePlace<T>) => boolean);
    /** The menu of a node, or of the space under them all. `chosen` is all that is selected, the node among them */
    menu?: (node: TreeNode<T> | undefined, chosen: TreeNode<T>[]) => readonly MenuItem[];
    /** A press anywhere on a branch opens and closes it, as folders do; else only its arrow does, as for pages */
    pressExpands?: boolean;
    /** What was searched for, marked in the names */
    query?: string;
    /** Said under an open branch that holds nothing */
    emptyText?: string;
    rowHeight?: number;
    indent?: number;
  }>(),
  {
    expanded: undefined,
    selection: undefined,
    renaming: undefined,
    validateName: undefined,
    canMove: undefined,
    menu: undefined,
    pressExpands: true,
    query: undefined,
    emptyText: 'Empty',
    rowHeight: 26,
    indent: 14,
  },
);

const emit = defineEmits<{
  'update:expanded': [ids: string[]];
  'update:selection': [ids: string[]];
  'update:renaming': [id: string | null];
  /** A branch was opened whose children aren't known */
  'load': [node: TreeNode<T>];
  /** Pressed, or Enter or Space on it */
  'open': [node: TreeNode<T>];
  /** Pressed twice, or Enter or Space on what is open already (`isCurrent`): what the first press showed is to stay */
  'keep': [node: TreeNode<T>];
  'rename': [node: TreeNode<T>, name: string];
  /** Editing its name has ended, whether or not `rename` came first */
  'rename-end': [node: TreeNode<T>];
  /** Delete was pressed on these */
  'remove': [nodes: TreeNode<T>[]];
  'move': [move: TreeMove<T>];
  /** They are being dragged: for adding to `event.dataTransfer` what another place can take them as */
  'drag': [event: DragEvent, nodes: TreeNode<T>[]];
  'drop-files': [files: File[], place: TreePlace<T>];
}>();

defineSlots<{
  icon?(scope: { node: TreeNode<T>; isOpen: boolean }): unknown;
  name?(scope: { node: TreeNode<T> }): unknown;
  /** At the end of a row: its columns in a table, its badges, its buttons */
  after?(scope: { node: TreeNode<T> }): unknown;
  /** In place of the rows when there are none */
  empty?(): unknown;
}>();

const tree = useTemplateRef<HTMLElement>('tree');
const context = useTemplateRef('context');
const treeId = useId();
const rowId = (index: number) => `${treeId}-${index}`;

const expandedIds = useHeld<readonly string[]>(
  () => props.expanded,
  (ids) => emit('update:expanded', [...ids]),
  [],
);
const selectedIds = useHeld<readonly string[]>(
  () => props.selection,
  (ids) => emit('update:selection', [...ids]),
  [],
);
const renamingId = useHeld<string | null>(
  () => props.renaming,
  (id) => emit('update:renaming', id),
  null,
);

const rows = computed(() => shownRows(props.nodes, new Set(expandedIds.value)));
const hasBranches = computed(() => rows.value.some((row) => row.isBranch));
const selected = computed(() => new Set(selectedIds.value));
const ids = computed(() => rows.value.map((row) => row.node.id));

// Where the keys are, which the selection usually is too
const active = ref<string>();
const activeIndex = computed(() => (active.value === undefined ? -1 : ids.value.indexOf(active.value)));
/** Where a selection made with Shift starts */
let anchor: string | undefined;

// A row the keys are on can go: deleted, renamed to another id, in a branch that closes. They go on from where it was
watch(ids, (now, before) => {
  if (active.value === undefined || now.includes(active.value) || document.activeElement !== tree.value) return;
  active.value = now[Math.min(before.indexOf(active.value), now.length - 1)];
});

function goTo(id: string) {
  active.value = id;
  void nextTick(() => document.getElementById(rowId(activeIndex.value))?.scrollIntoView({ block: 'nearest' }));
}

function setOpen(node: TreeNode<T>, isOpen: boolean) {
  expandedIds.value = isOpen ? [...expandedIds.value, node.id] : expandedIds.value.filter((id) => id !== node.id);
  if (isOpen && !node.children) emit('load', node);
}

function select(chosen: readonly string[]) {
  selectedIds.value = chosen;
  if (props.multiple && chosen.length > 1) announce(`${chosen.length} selected`);
}

function toggle(id: string) {
  anchor = id;
  select(selected.value.has(id) ? selectedIds.value.filter((other) => other !== id) : [...selectedIds.value, id]);
}

function selectUpTo(id: string, keysWereOn: string | undefined) {
  // What was taken out since is not where it starts: that is what was chosen last, or with nothing chosen where the keys were
  if (anchor === undefined || !selected.value.has(anchor)) anchor = selectedIds.value.at(-1) ?? keysWereOn;
  if (anchor === undefined || !ids.value.includes(anchor)) anchor = id;
  const [from, to] = [ids.value.indexOf(anchor), ids.value.indexOf(id)].sort((a, b) => a - b);
  select(ids.value.slice(from, to + 1));
}

function selectOnly(id: string) {
  anchor = id;
  select([id]);
}

function open(node: TreeNode<T>, isBranch: boolean, isOpen: boolean) {
  if (isBranch && props.pressExpands) setOpen(node, !isOpen);
  emit('open', node);
}

/** The row an event is about, unless it is about a button or a field in it */
function rowOf(event: Event) {
  const element = event.target as Element;
  const row = element.closest<HTMLElement>('[role="treeitem"]');
  const control = element.closest('button, a, input, select, textarea');
  if (!row || (control && row.contains(control))) return undefined;
  return rows.value[Number(row.dataset.index)];
}

function press(event: MouseEvent) {
  if (event.target === tree.value && props.multiple && selectedIds.value.length > 0) return select([]);
  const row = rowOf(event);
  if (!row) return;
  const { node, isBranch, isOpen } = row;
  if ((event.target as Element).closest('[data-tree-chevron]')) return setOpen(node, !isOpen);
  const keysWereOn = active.value;
  active.value = node.id;
  if (props.multiple && (event.metaKey || event.ctrlKey)) return toggle(node.id);
  if (props.multiple && event.shiftKey) return selectUpTo(node.id, keysWereOn);
  selectOnly(node.id);
  // The second press of two is `keep`, which would close what the first has opened
  if (event.detail < 2) open(node, isBranch, isOpen);
}

function keep(event: MouseEvent) {
  const row = rowOf(event);
  if (row && !(event.target as Element).closest('[data-tree-chevron]')) emit('keep', row.node);
}

function enter() {
  if (activeIndex.value === -1) active.value = ids.value.find((id) => selected.value.has(id)) ?? ids.value[0];
}

let typed = '';
let typedAt = -Infinity;

function goToTyped(letter: string) {
  const now = performance.now();
  typed = now - typedAt < 700 ? typed + letter : letter;
  typedAt = now;
  // The first letter looks past the row it is on, so that typing it again goes on to the next
  const start = Math.max(activeIndex.value, 0) + (typed.length === 1 ? 1 : 0);
  const found = [...rows.value.slice(start), ...rows.value.slice(0, start)].find(({ node }) => node.name.toLowerCase().startsWith(typed));
  if (found) walkTo(found.node.id);
}

function walkTo(id: string | undefined, event?: KeyboardEvent) {
  if (id === undefined) return;
  const keysWereOn = active.value;
  goTo(id);
  if (props.multiple && event?.shiftKey) selectUpTo(id, keysWereOn);
  // With Cmd or Ctrl the keys go elsewhere and leave the selection, for one more to be added to it
  else if (!props.multiple || !(event?.metaKey || event?.ctrlKey)) selectOnly(id);
}

function onKey(event: KeyboardEvent) {
  const at = activeIndex.value;
  const row = rows.value[at];
  if (event.isComposing || !act(event, at, row)) return;
  event.preventDefault();
  event.stopPropagation();
}

/** Does what a key asks for, and answers whether it asked for anything */
function act(event: KeyboardEvent, at: number, row: (typeof rows.value)[number] | undefined): boolean {
  const { key } = event;
  const isModified = event.metaKey || event.ctrlKey;
  if (event.altKey) {
    if (row && props.movable && props.ordered) onMoveKey(event, row.node.id);
    return false;
  }
  if (key === 'ArrowDown') walkTo(ids.value[Math.min(at + 1, ids.value.length - 1)], event);
  else if (key === 'ArrowUp') walkTo(ids.value[Math.max(at - 1, 0)], event);
  else if (key === 'Home') walkTo(ids.value[0], event);
  else if (key === 'End') walkTo(ids.value.at(-1), event);
  else if (key === 'Escape' && props.multiple && selectedIds.value.length > 0) select([]);
  else if (key === 'a' && isModified && props.multiple) select(selected.value.size === ids.value.length ? [] : ids.value);
  else if (!row) return false;
  else if (key === 'ArrowRight' && row.isBranch) {
    if (!row.isOpen) setOpen(row.node, true);
    else if (row.node.children?.length) walkTo(row.node.children[0].id);
  } else if (key === 'ArrowLeft' && row.isOpen) setOpen(row.node, false);
  else if (key === 'ArrowLeft') walkTo(row.parent?.id);
  else if (key === 'Enter' && isModified && props.multiple) {
    // Held down, it would take the row in and out
    if (!event.repeat) toggle(row.node.id);
  } else if ((key === 'F2' || (key === 'Enter' && props.enterRenames)) && isAmong(props.renamable, row.node))
    renamingId.value = row.node.id;
  else if (key === 'Enter' || (key === ' ' && !isModified)) {
    open(row.node, row.isBranch, row.isOpen);
    if (row.node.isCurrent) emit('keep', row.node);
  } else if (key === 'Delete' || key === 'Backspace') emit('remove', acted(row.node));
  else if (key === 'ContextMenu' || (key === 'F10' && event.shiftKey)) return openMenu(at);
  else if (key.length === 1 && !isModified) goToTyped(key.toLowerCase());
  else return false;
  return true;
}

const isAmong = <One>(which: boolean | ((one: One) => boolean) | undefined, one: One) =>
  typeof which === 'function' ? which(one) : which === true;

/** What something done to a node is done to: all that is selected when it is one of them */
const acted = (node: TreeNode<T>) => (selected.value.has(node.id) ? topmost(rows.value, selected.value) : [node]);

const rowOfId = (id: string) => rows.value.find((row) => row.node.id === id);
const isClosedBranch = (id: string) => {
  const row = rowOfId(id);
  return row?.isBranch === true && !row.isOpen;
};

const step = (key: MoveKey) => (id: string) => {
  const node = rowOfId(id)?.node;
  const place = stepOf(rows.value, id, key);
  if (!node || !place || !canPut([node], place)) return false;
  if (place.position === 'inside' && place.target && !expandedIds.value.includes(place.target.id)) setOpen(place.target, true);
  emit('move', { nodes: [node], ...place });
  goTo(id);
  return true;
};

const { onMoveKey } = useMoveKeys<string>({
  moves: { ArrowUp: step('ArrowUp'), ArrowDown: step('ArrowDown'), ArrowLeft: step('ArrowLeft'), ArrowRight: step('ArrowRight') },
  placeOf(id) {
    const row = rowOfId(id);
    if (!row) return undefined;
    return `${row.position} of ${row.count}${row.parent ? ` in ${row.parent.name}` : ''}`;
  },
  nameOf: (id) => rowOfId(id)?.node.name ?? '',
});

/** Why what is being renamed can't be called that */
function problemWith(name: string): string | undefined {
  const row = renamingId.value === null ? undefined : rowOfId(renamingId.value);
  return row && props.validateName?.(row.node, name);
}

function endRename(node: TreeNode<T>, byKey: boolean) {
  renamingId.value = null;
  emit('rename-end', node);
  if (byKey) tree.value?.focus();
}

/** The keys that ask for a menu ask it of what has the focus, which is the tree and not the row they are on */
function openMenu(index: number): boolean {
  const element = document.getElementById(rowId(index));
  if (!element || menuFor(element).length === 0) return false;
  context.value?.openOn(element);
  return true;
}

const nodeAt = (element: Element) => rows.value[Number(element.closest<HTMLElement>('[role="treeitem"]')?.dataset.index)]?.node;
function menuFor(clicked: Element) {
  const node = nodeAt(clicked);
  return props.menu?.(node, node ? chosenWith(node) : []) ?? [];
}

/** All that is selected when a node is one of them, and else the node alone, which is selected once its menu opens */
const chosenWith = (node: TreeNode<T>) =>
  selected.value.has(node.id) ? rows.value.flatMap((row) => (selected.value.has(row.node.id) ? row.node : [])) : [node];

/** A menu is about what is selected, so what it was asked for on becomes that */
function selectForMenu(clicked: Element) {
  const node = nodeAt(clicked);
  if (!node) return;
  active.value = node.id;
  if (!selected.value.has(node.id)) selectOnly(node.id);
}

const dragged = shallowRef<TreeNode<T>[]>([]);
const drop = shallowRef<TreePlace<T>>();

/**
 * All that each row is drawn from. One that is given what it had isn't drawn again, so a key that goes from one row to the
 * next draws two of them and not the thousand there are.
 */
const drawnRows = computed(() =>
  rows.value.map((row, index) => ({
    id: rowId(index),
    index,
    row,
    isSelected: selected.value.has(row.node.id),
    isActive: index === activeIndex.value,
    isRenaming: row.node.id === renamingId.value,
    isDragged: dragged.value.includes(row.node),
    isDraggable: props.movable,
    drop: drop.value?.target?.id === row.node.id ? drop.value.position : undefined,
    hasBranches: hasBranches.value,
    height: props.rowHeight,
    indent: props.indent,
    query: props.query,
    emptyText: props.emptyText,
    isFileName: isAmong(props.fileNames, row.node),
  })),
);

/** Each of them by itself: nodes that are given anew are mostly the ones there were, under another that has changed */
const partsOf = ({ row: { parent: _parent, ...row }, ...given }: (typeof drawnRows.value)[number]) => [
  ...Object.values(row),
  ...Object.values(given),
];

let opening: ReturnType<typeof setTimeout> | undefined;

function startDrag(event: DragEvent) {
  const row = rowOf(event);
  if (!row || !event.dataTransfer) return;
  dragged.value = acted(row.node);
  event.dataTransfer.effectAllowed = 'copyMove';
  if (dragged.value.length > 1) dragLabel(event.dataTransfer, `${dragged.value.length} items`);
  emit('drag', event, dragged.value);
}

function canPut(nodes: readonly TreeNode<T>[], place: TreePlace<T>): boolean {
  if (place.target && isWithin(place.target, nodes)) return false;
  if (!props.ordered && nodes.every((node) => rowOfId(node.id)?.parent?.id === place.target?.id)) return false;
  return props.canMove?.(nodes, place) ?? true;
}

/** The places the pointer may mean, the likeliest first */
function placesAt(event: DragEvent): TreePlace<T>[] {
  const element = (event.target as Element).closest<HTMLElement>('[role="treeitem"]');
  const row = element && rows.value[Number(element.dataset.index)];
  if (!row) return [{ target: undefined, position: 'inside' }];
  const { node } = row;
  if (!props.ordered) return [{ target: row.isBranch || props.nests ? node : row.parent, position: 'inside' }];
  const { top, height } = element.getBoundingClientRect();
  const part = (event.clientY - top) / height;
  // The line under an open branch is over the first of its children
  const first = row.isOpen ? node.children?.[0] : undefined;
  const beside: TreePlace<T> =
    part < 0.5 ? { target: node, position: 'before' } : first ? { target: first, position: 'before' } : { target: node, position: 'after' };
  return part > 0.25 && part < 0.75 ? [{ target: node, position: 'inside' }, beside] : [beside];
}

function dragOver(event: DragEvent) {
  const { dataTransfer } = event;
  if (!dataTransfer) return;
  const areFiles = dragged.value.length === 0 && dataTransfer.types.includes('Files');
  if (areFiles ? !props.takesFiles : dragged.value.length === 0) return;
  event.preventDefault();
  const place = placesAt(event).find((other) => (areFiles ? isAmong(props.takesFiles, other) : canPut(dragged.value, other)));
  dataTransfer.dropEffect = !place ? 'none' : areFiles ? 'copy' : 'move';
  if (place?.target?.id === drop.value?.target?.id && place?.position === drop.value?.position && place && drop.value) return;
  drop.value = place;
  clearTimeout(opening);
  const { target } = place ?? {};
  // Held over a closed branch, it opens, so that something can be put further down
  if (place?.position === 'inside' && target && isClosedBranch(target.id)) opening = setTimeout(setOpen, 600, target, true);
}

function dragLeave(event: DragEvent) {
  if (tree.value?.contains(event.relatedTarget as Node | null)) return;
  clearTimeout(opening);
  drop.value = undefined;
}

function putDown(event: DragEvent) {
  const place = drop.value;
  const nodes = dragged.value;
  if (!place) return endDrag();
  event.preventDefault();
  event.stopPropagation();
  endDrag();
  if (nodes.length > 0) emit('move', { nodes, ...place });
  else emit('drop-files', Array.from(event.dataTransfer?.files ?? []), place);
}

function endDrag() {
  clearTimeout(opening);
  dragged.value = [];
  drop.value = undefined;
}

onBeforeUnmount(() => clearTimeout(opening));

defineExpose({
  focus: () => tree.value?.focus(),
  /** Scrolls to a node whose branches are open, and puts the keys on it */
  reveal: goTo,
});
</script>
