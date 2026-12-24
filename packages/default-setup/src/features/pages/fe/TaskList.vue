<template>
  <!-- As tall as the row it stands in, without a height of its own, as `PagesPanel` is -->
  <section
    class="flex w-64 shrink-0 flex-col border-line bg-base"
    :class="pages.settings.tasksAt === 'right' ? 'border-l' : 'border-r'"
    :aria-label="`Tasks of ${titleOf(list)}`"
  >
    <header class="flex h-9 shrink-0 items-center gap-0.5 px-2">
      <RowButton class="flex-1 font-medium" :current="current === list.id" @click="pages.open(list.id)">
        <template #icon><PageIcon :page="list" /></template>
        {{ titleOf(list) }}
        <template v-if="tasks.length > 0" #after>{{ done }}/{{ tasks.length }}<span class="sr-only"> done</span></template>
      </RowButton>
      <IconButton :icon="Plus" label="New task" @click="addTask" />
      <Menu :items="() => pageMenu(pages, list, { isOpen: true })" align="end">
        <IconButton :icon="Ellipsis" label="What to do with the list" />
      </Menu>
    </header>

    <!-- eslint-disable-next-line vuejs-accessibility/no-static-element-interactions -- a key of the tree in it, which has the focus -->
    <div class="min-h-0 flex-1 overflow-y-auto px-1 pb-2" @keydown.capture="onKey">
      <Tree
        ref="rows"
        v-model:expanded="expanded"
        v-model:selection="selection"
        v-model:renaming="renaming"
        :label="`Tasks of ${titleOf(list)}`"
        :nodes="nodes"
        multiple
        renamable
        movable
        ordered
        :press-expands="false"
        empty-text="No tasks in it"
        :can-move="canMove"
        :menu="menuOf"
        :validate-name="problemWith"
        @open="openTask($event)"
        @keep="openTask($event, { alone: true })"
        @rename="rename"
        @remove="remove"
        @move="move"
      >
        <template #icon="{ node, isOpen }">
          <template v-if="'page' in node.data && isTask(node.data.page)">
            <Checkbox
              :label="`${node.name} is done`"
              hide-label
              :model-value="node.data.page.completed === true"
              @update:model-value="pages.change(node.data.page.id, { completed: $event })"
            />
            <span v-if="node.data.page.icon" class="shrink-0 text-sm leading-none">{{ node.data.page.icon }}</span>
          </template>
          <RowIcon v-else :item="node.data" :is-open="isOpen" />
        </template>
        <template #empty>
          <EmptyState title="No tasks yet" :icon="ListChecks"><Button size="sm" @click="addTask">New task</Button></EmptyState>
        </template>
      </Tree>
    </div>

    <div v-if="done > 0" class="shrink-0 border-t border-line px-2 py-1">
      <RowButton :icon="list.hideCompleted ? Eye : EyeOff" @click="pages.change(list.id, { hideCompleted: !list.hideCompleted })">
        {{ list.hideCompleted ? 'Show' : 'Hide' }} {{ done }} done
      </RowButton>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { Ellipsis, Eye, EyeOff, ListChecks, Plus } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import Checkbox from '@apackdev/ui/design/Checkbox';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import Menu from '@apackdev/ui/design/Menu';
import RowButton from '@apackdev/ui/design/RowButton';
import Tree from '@apackdev/ui/design/Tree';
import type { PageId } from '../entities.ts';
import { isTask, shownUnder, titleOf, type PageEntry } from '../tree.ts';
import { newItems, pageMenu } from './menus.ts';
import { nodesOf, type Node } from './nodes.ts';
import PageIcon from './PageIcon.vue';
import { usePages } from './pages.ts';
import RowIcon from './RowIcon.vue';
import { useRows } from './rows.ts';

const props = defineProps<{
  list: PageEntry;
  /** The page that is open beside it: a task of it, or the list itself */
  current: PageId | undefined;
}>();

const pages = usePages();
const { tree } = pages;

const nodes = computed(() => nodesOf(shownUnder(tree.value, props.list), (page) => shownUnder(tree.value, page)));
const tasks = computed(() => tree.value.under(props.list.id).filter(isTask));
const done = computed(() => tasks.value.filter(({ completed }) => completed).length);

const expanded = ref<string[]>([]);
const selection = ref<string[]>([]);
const renaming = ref<string | null>(null);
const { canMove, menuOf, move, problemWith, remove, rename } = useRows(pages, {
  renaming,
  menu: () => newItems(pages, { target: props.list.id, position: 'inside' }),
});

const addTask = () => void pages.add({ completed: false }, { target: props.list.id, position: 'inside' });
function openTask({ data }: Node, options?: { alone?: true }) {
  if ('page' in data) pages.open(data.page.id, options);
}

/** ⌘↓ opens the task the keys are on by itself, as pressing it twice does */
function onKey(event: KeyboardEvent) {
  if (event.key !== 'ArrowDown' || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
  const [id] = selection.value;
  const page = selection.value.length === 1 ? tree.value.page(id) : undefined;
  if (!page) return;
  event.preventDefault();
  event.stopPropagation();
  pages.open(page.id, { alone: true });
}

const rows = useTemplateRef<{ reveal(id: string): void }>('rows');
watch(
  () => props.current,
  async (current) => {
    if (!current || current === props.list.id) return void (selection.value = []);
    const above: string[] = tree.value.above(current).map(({ id }) => id);
    expanded.value = [...new Set([...expanded.value, ...above])];
    if (!selection.value.includes(current)) selection.value = [current];
    await nextTick();
    rows.value?.reveal(current);
  },
  { immediate: true },
);
</script>
