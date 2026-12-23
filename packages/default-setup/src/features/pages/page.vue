<template>
  <div role="presentation" class="flex h-full min-h-0 bg-surface text-fg" @keydown="onKey">
    <PagesPanel ref="panel" class="shrink-0 border-r border-line" :style="{ width: `${width}px` }" />
    <PanelResizer orientation="horizontal" subtle label="Width of the tree" @resize="width = widthOf(width + $event)" />

    <!-- The tree takes files too, at a place in it -->
    <div
      role="presentation"
      data-testid="page-canvas"
      class="relative h-full min-w-0 flex-1"
      @dragenter="onDragEnter"
      @dragleave="onDragLeave"
      @dragover="onDragOver"
      @drop.capture="onDrop"
    >
      <TrashList v-if="place.at('trash')" />
      <DiskFile v-else-if="file" :id="file.id" :key="pages.opened.value" :file="file.file" />
      <PageView v-else-if="page" :id="page.id" :alone="page.alone" />
      <WelcomePage v-else />
      <div
        v-if="isDragging"
        class="pointer-events-none absolute inset-2 z-panel flex items-center justify-center rounded-lg border-2 border-dashed border-accent bg-accent/10 text-sm font-medium text-accent"
      >
        Drop Markdown or text files to make pages of them
      </div>
    </div>
    <FolderDialog />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue';
import { usePageCommands } from '@apackdev/sdk/fe';
import { useExternalFileDrag } from '@apackdev/ui/composables/useExternalFileDrag';
import PanelResizer from '@apackdev/ui/layout/panel-resizer';
import DiskFile from './fe/DiskFile.vue';
import { openSurface, ref as refOf } from './fe/doors.ts';
import FolderDialog from './fe/FolderDialog.vue';
import { providePages } from './fe/pages.ts';
import PagesPanel from './fe/PagesPanel.vue';
import PageView from './fe/PageView.vue';
import TrashList from './fe/TrashList.vue';
import WelcomePage from './fe/WelcomePage.vue';
import { titleOf, type PageEntry } from './tree.ts';

const pages = providePages();
const { place, tree, stored } = pages;
const page = computed(() => place.at('Document'));
const file = computed(() => place.at('file'));

const crumbOf = (entry: PageEntry) => ({
  label: entry.icon ? `${entry.icon} ${titleOf(entry)}` : titleOf(entry),
  to: { name: 'Document' as const, params: { id: entry.id } },
});
place.breadcrumbs(() => {
  const id = file.value?.id ?? page.value?.id;
  if (!id) return place.at('trash') ? [{ label: 'Trash' }] : [];
  const entry = tree.value.page(id);
  if (!entry)
    return [{ label: 'Trash', to: { name: 'trash', params: {} } }, { label: pages.shown.data?.title && titleOf(pages.shown.data) }];
  const crumbs = [...tree.value.above(id), entry].map(crumbOf);
  return file.value ? [...crumbs, ...file.value.file.split('/').map((label) => ({ label }))] : crumbs;
});

const widthOf = (wanted: number) => Math.min(Math.max(wanted, 180), 480);
const width = ref(widthOf(Number(stored.get('width') ?? 250)));
watch(width, (now) => stored.set('width', String(now)));

const panel = useTemplateRef<{ focusSearch(): void }>('panel');
usePageCommands({
  'new-page': () => void pages.add({}),
  'new-task-list': () => void pages.add({ type: 'tasklist' }),
  'search-pages': () => panel.value?.focusSearch(),
  'link-folder': () => pages.linkFolder(),
  import: () => pages.importPages(),
  export: () => pages.exportPages(),
});
function onKey(event: KeyboardEvent) {
  if (event.key.toLowerCase() !== 'f' || !(event.metaKey || event.ctrlKey) || event.altKey) return;
  event.preventDefault();
  openSurface(refOf('pages'), { type: 'PAGE.RUN', name: event.shiftKey ? 'search-pages' : 'find' });
}

/** Files that hold text become pages. A picture is the editor's, which puts it where it is dropped */
const isText = ({ type, kind }: DataTransferItem) => kind === 'file' && !type.startsWith('image/');
const { isDragging, onDragEnter, onDragLeave, onDrop } = useExternalFileDrag({
  accept: ({ items }) => [...items].some(isText),
  onDrop(event) {
    event.preventDefault();
    event.stopPropagation();
    void pages.addFiles([...(event.dataTransfer?.files ?? [])]);
  },
});
function onDragOver(event: DragEvent) {
  if (isDragging.value) event.preventDefault();
}
</script>
