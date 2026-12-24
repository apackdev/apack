<template>
  <div
    :id="id"
    role="treeitem"
    :data-index="index"
    :draggable="(isDraggable && !isRenaming) || undefined"
    :aria-level="row.level"
    :aria-posinset="row.position"
    :aria-setsize="row.count"
    :aria-expanded="row.isBranch ? row.isOpen : undefined"
    :aria-selected="isSelected"
    :aria-current="row.node.isCurrent || undefined"
    class="group/row relative flex cursor-default select-none items-center gap-1.5 rounded pr-1.5 text-sm"
    :class="[
      isSelected ? 'bg-selected text-fg' : [row.node.isFaint ? 'text-fg-subtle' : 'text-fg-muted', 'hover:bg-hover hover:text-fg'],
      isActive
        && 'group-focus-visible/tree:outline group-focus-visible/tree:outline-1 group-focus-visible/tree:-outline-offset-1 group-focus-visible/tree:outline-accent',
      drop === 'inside' && 'bg-accent/15 ring-1 ring-inset ring-accent',
      isDragged && 'opacity-50',
    ]"
    :style="{ height: `${height}px`, paddingLeft: `${inset}px` }"
  >
    <span v-if="row.node.isCurrent" class="absolute inset-y-1 left-0 w-0.5 rounded-full bg-accent" aria-hidden="true" />
    <!-- They show at once: fading in, those of 2,000 rows held the window up for 120 ms as the pointer came to them (2026-12-24) -->
    <span
      v-for="level in row.level - 1"
      :key="level"
      class="pointer-events-none invisible absolute inset-y-0 w-px bg-line group-hover/tree:visible"
      :style="{ left: `${insetOf(level) + 7}px` }"
      aria-hidden="true"
    />
    <span
      v-if="row.isBranch"
      class="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-fg-subtle hover:text-fg"
      data-tree-chevron
      aria-hidden="true"
    >
      <ChevronRight :size="14" class="transition-transform duration-fast" :class="row.isOpen && 'rotate-90'" />
    </span>
    <span v-else-if="hasBranches" class="w-4 shrink-0" />
    <!-- Of a faint row only the picture is see-through. Its name has the quietest color that can be read -->
    <span :class="row.node.isFaint ? 'inline-flex shrink-0 items-center gap-1.5 opacity-60 empty:hidden' : 'contents'">
      <slot name="icon" :node="row.node" :is-open="row.isOpen">
        <component :is="row.node.icon" v-if="row.node.icon" :size="14" class="shrink-0 text-fg-subtle" aria-hidden="true" />
      </slot>
    </span>
    <RenameField
      v-if="isRenaming"
      :name="row.node.name"
      :label="`Name of ${row.node.name || 'the new item'}`"
      :validate="validate"
      :is-file-name="isFileName"
      @rename="emit('rename', $event)"
      @end="emit('renamed', $event)"
    />
    <slot v-else name="name" :node="row.node">
      <Highlight :text="row.node.name" :query="query" class="min-w-0 flex-1 truncate" />
    </slot>
    <slot v-if="!isRenaming" name="after" :node="row.node" />
    <span
      v-if="drop === 'before' || drop === 'after'"
      class="pointer-events-none absolute right-0 z-panel h-0.5 rounded-full bg-accent"
      :class="drop === 'before' ? '-top-px' : '-bottom-px'"
      :style="{ left: `${inset}px` }"
      aria-hidden="true"
    />
  </div>
  <div v-if="row.note" class="flex items-center gap-1.5 text-xs text-fg-subtle" :style="noteStyle">
    <Spinner v-if="row.note === 'loading'" size="sm" label="Loading" />
    <span v-else class="truncate" :class="row.note === 'problem' && 'text-danger'">
      {{ row.note === 'problem' ? row.node.problem : emptyText }}
    </span>
  </div>
</template>

<script setup lang="ts" generic="T">
import { computed } from 'vue';
import { ChevronRight } from 'lucide-vue-next';
import Highlight from '../Highlight.vue';
import Spinner from '../Spinner.vue';
import RenameField from '../RenameField.vue';
import type { TreeNode, TreePlace, TreeRow } from './tree-rows.ts';

const props = defineProps<{
  id: string;
  index: number;
  row: TreeRow<T>;
  isSelected: boolean;
  isActive: boolean;
  isRenaming: boolean;
  isDragged: boolean;
  isDraggable: boolean;
  drop: TreePlace['position'] | undefined;
  hasBranches: boolean;
  height: number;
  indent: number;
  query?: string;
  emptyText: string;
  validate?: (name: string) => string | undefined;
  isFileName?: boolean;
}>();

const emit = defineEmits<{ rename: [name: string]; renamed: [byKey: boolean] }>();

defineSlots<{
  icon?(scope: { node: TreeNode<T>; isOpen: boolean }): unknown;
  name?(scope: { node: TreeNode<T> }): unknown;
  after?(scope: { node: TreeNode<T> }): unknown;
}>();

const insetOf = (level: number) => 6 + (level - 1) * props.indent;
const inset = computed(() => insetOf(props.row.level));
const noteStyle = computed(() => ({ height: `${props.height}px`, paddingLeft: `${insetOf(props.row.level + 1) + 22}px` }));
</script>
