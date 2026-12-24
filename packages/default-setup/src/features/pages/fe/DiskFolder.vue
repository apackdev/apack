<template>
  <section class="flex h-full flex-col" :aria-label="titleOf(page)">
    <header class="mx-auto flex w-full max-w-3xl shrink-0 items-center gap-1 px-6 pb-3 pt-9">
      <div class="min-w-0 flex-1">
        <h1 class="flex items-center gap-2 text-xl font-semibold text-fg">
          <PageIcon :page="page" :size="20" />
          <span class="truncate">{{ titleOf(page) }}</span>
        </h1>
        <p class="flex min-w-0 items-center gap-1 text-xs text-fg-subtle">
          <span class="truncate">{{ page.path }}</span>
          <CopyButton :text="page.path!" label="Copy path" />
        </p>
      </div>
      <template v-if="!problem">
        <IconButton :icon="FilePlus2" label="New file" @click="files.addFile(top)" />
        <IconButton :icon="FolderPlus" label="New folder" @click="files.addFolder(top)" />
        <IconButton :icon="RefreshCw" label="Read again" @click="folders.refresh(page.id)" />
        <IconButton :icon="FolderOpen" label="Show in the file manager" @click="files.show(page.path!)" />
      </template>
      <Menu v-if="entry" :items="() => pageMenu(pages, entry!, { isOpen: true })" align="end">
        <IconButton :icon="Ellipsis" label="What to do with the folder" />
      </Menu>
    </header>

    <EmptyState v-if="problem" title="This folder can't be read" :text="problem" :icon="FolderX">
      <Button variant="solid" tone="accent" @click="pages.relinkFolder(page.id)">Choose the folder again…</Button>
      <Button @click="folders.refresh(page.id)">Try again</Button>
      <Button @click="pages.trash([page.id])">Remove from the pages</Button>
    </EmptyState>
    <div v-else class="@container mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col overflow-y-auto px-4 pb-10">
      <div
        v-if="nodes?.length"
        role="group"
        aria-label="Order of the files"
        class="sticky top-0 z-panel mb-1 flex shrink-0 border-b border-line bg-surface pb-1"
      >
        <Button
          v-for="{ by, label, look } in COLUMNS"
          :key="by"
          variant="ghost"
          size="sm"
          class="!justify-start aria-pressed:text-fg"
          :class="look"
          :aria-pressed="order.by === by"
          :title="order.by !== by ? undefined : order.isDescending ? 'Descending' : 'Ascending'"
          @click="order = pressed(order, by)"
        >
          {{ label }}
          <component :is="order.isDescending ? ArrowDown : ArrowUp" v-if="order.by === by" :size="12" aria-hidden="true" />
        </Button>
      </div>
      <Tree
        v-if="nodes"
        v-model:expanded="pages.expanded.value"
        v-model:selection="selection"
        v-model:renaming="renaming"
        class="!min-h-0 shrink-0 grow"
        :label="`Files of ${titleOf(page)}`"
        :nodes="nodes"
        multiple
        renamable
        :file-names="isFile"
        movable
        :can-move="canMove"
        :menu="menuOf"
        :validate-name="problemWith"
        @open="open"
        @rename="rename"
        @remove="remove"
        @move="move"
      >
        <template #icon="{ node, isOpen }"><RowIcon :item="node.data" :is-open="isOpen" /></template>
        <template #after="{ node: { data } }">
          <span
            v-if="'entry' in data"
            data-testid="file-facts"
            class="-mr-1.5 hidden shrink-0 whitespace-nowrap text-xs text-fg-subtle @xl:flex"
          >
            <span class="w-20 truncate px-2">{{ kindInWords(data.entry) }}</span>
            <span class="w-20 px-2 text-right">{{ data.entry.size === undefined ? '' : formatSize(data.entry.size) }}</span>
            <span class="w-40 px-2 text-right">{{ formatDateTime(data.entry.changedAt) }}</span>
          </span>
        </template>
        <template #empty><EmptyState title="There is nothing in this folder" :icon="FolderOpen" /></template>
      </Tree>
      <LoadState v-else :of="{ refresh: () => folders.refresh(page.id) }" what="the folder" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ArrowDown, ArrowUp, Ellipsis, FilePlus2, FolderOpen, FolderPlus, FolderX, RefreshCw } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import CopyButton from '@apackdev/ui/design/CopyButton';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import LoadState from '@apackdev/ui/design/LoadState';
import Menu from '@apackdev/ui/design/Menu';
import Tree from '@apackdev/ui/design/Tree';
import { formatDateTime, formatSize } from '@apackdev/ui/format';
import type { PageFile } from '../files.ts';
import { titleOf } from '../tree.ts';
import type { OpenPage } from '../views.ts';
import { inOrder, kindInWords, pressed, type FileOrder } from './file-order.ts';
import { pageMenu } from './menus.ts';
import { nodesOf, type Listing, type Node } from './nodes.ts';
import PageIcon from './PageIcon.vue';
import { usePages } from './pages.ts';
import RowIcon from './RowIcon.vue';
import { useRows } from './rows.ts';

const props = defineProps<{ page: OpenPage }>();

const pages = usePages();
const { files, folders, stored, tree } = pages;
const top: PageFile = { id: props.page.id, file: '' };

/** What is told of each file where there is room for it, as wide in the rows as over them */
const COLUMNS: { by: FileOrder['by']; label: string; look: string }[] = [
  { by: 'name', label: 'Name', look: '@xl:flex-1' },
  { by: 'kind', label: 'Kind', look: '@xl:w-20' },
  { by: 'size', label: 'Size', look: '@xl:w-20 @xl:flex-row-reverse' },
  { by: 'changed', label: 'Changed', look: '@xl:w-40 @xl:flex-row-reverse' },
];
const order = ref(JSON.parse(stored.get('files-by') ?? '{"by":"name","isDescending":false}') as FileOrder);
watch(order, (now) => stored.set('files-by', JSON.stringify(now)));

function listed(folder: PageFile): Listing | undefined {
  const listing = folders.listed(folder);
  return listing && 'entries' in listing ? { entries: inOrder(listing.entries, order.value) } : listing;
}

const entry = computed(() => tree.value.page(props.page.id));
const row = computed(() => entry.value && nodesOf([entry.value], () => [], listed)[0]);
const nodes = computed(() => row.value?.children);
const problem = computed(() => row.value?.problem);

const selection = ref<string[]>([]);
const renaming = ref<string | null>(null);
const { canMove, isFile, menuOf, move, problemWith, remove, rename } = useRows(pages, {
  renaming,
  menu: () => [
    { label: 'New file', icon: FilePlus2, run: () => void files.addFile(top) },
    { label: 'New folder', icon: FolderPlus, run: () => void files.addFolder(top) },
  ],
});

function open({ data }: Node) {
  // A folder in it opens by itself, as its row is pressed
  if ('entry' in data && data.entry.kind !== 'folder') files.open(data);
}
</script>
