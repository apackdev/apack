<template>
  <Tree
    ref="rows"
    v-model:expanded="pages.expanded.value"
    v-model:selection="selection"
    v-model:renaming="pages.renaming.value"
    label="Pages"
    :nodes="nodes"
    multiple
    renamable
    :file-names="isFile"
    movable
    ordered
    :takes-files="takesFiles"
    :press-expands="false"
    empty-text="No pages in it"
    :can-move="canMove"
    :menu="menuOf"
    :validate-name="problemWith"
    @open="open"
    @rename="rename"
    @remove="remove"
    @move="move"
    @drop-files="dropFiles"
  >
    <template #icon="{ node, isOpen }"><RowIcon :item="node.data" :is-open="isOpen" /></template>
    <template #after="{ node }">
      <!-- A screen reader would read it as a part of each row's name. The row's menu has it too -->
      <IconButton
        v-if="'page' in node.data && node.data.page.path === undefined"
        :icon="Plus"
        :label="`New page in ${node.name}`"
        size="sm"
        tabindex="-1"
        aria-hidden="true"
        class="!h-5 !w-5 opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100"
        @click="pages.add({}, { target: node.data.page.id, position: 'inside' })"
      />
    </template>
  </Tree>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { Plus } from 'lucide-vue-next';
import IconButton from '@apackdev/ui/design/IconButton';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import Tree, { type TreePlace } from '@apackdev/ui/design/Tree';
import { shownUnder } from '../tree.ts';
import { newPlaceOf, nodesOf, type Item, type Node } from './nodes.ts';
import { usePages } from './pages.ts';
import RowIcon from './RowIcon.vue';
import { useRows } from './rows.ts';

const props = defineProps<{
  /** What opens beside its rows */
  menu: () => MenuItem[];
}>();

const pages = usePages();
const { tree, folders, files } = pages;

const nodes = computed(() => nodesOf(shownUnder(tree.value), (page) => shownUnder(tree.value, page), folders.listed));

const selection = ref<string[]>([]);
const { canMove, isFile, menuOf, move, problemWith, remove, rename } = useRows(pages, {
  renaming: pages.renaming,
  menu: props.menu,
});

function open({ id, data }: Node) {
  if ('page' in data) return pages.open(data.page.id);
  if (data.entry.kind !== 'folder') return files.open(data);
  const { value: expanded } = pages.expanded;
  pages.expanded.value = expanded.includes(id) ? expanded.filter((other) => other !== id) : [...expanded, id];
}

const takesFiles = (at: TreePlace<Item>) => newPlaceOf(tree.value, at) !== undefined;
const dropFiles = (dropped: File[], at: TreePlace<Item>) => void pages.addFiles(dropped, newPlaceOf(tree.value, at));

const rows = useTemplateRef<{ reveal(id: string): void }>('rows');
/** What is opened from elsewhere is found here: everything above it opens, and it is chosen */
watch(
  pages.shownRow,
  async (now, before = []) => {
    if (now.join() === before.join()) return;
    const name = now.at(-1);
    if (name === undefined) return void (selection.value = []);
    for (const above of now.slice(0, -1)) pages.expand(above);
    if (!selection.value.includes(name)) selection.value = [name];
    await nextTick();
    rows.value?.reveal(name);
  },
  { immediate: true },
);
</script>
