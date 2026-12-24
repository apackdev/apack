<template>
  <div
    role="presentation"
    class="relative flex h-full flex-col bg-surface"
    @dragenter="onDragEnter"
    @dragleave="onDragLeave"
    @dragover.prevent
    @drop.capture="onDrop"
  >
    <div
      v-if="isDragging"
      class="pointer-events-none absolute inset-0 z-panel flex items-center justify-center border-2 border-dashed border-accent bg-accent/10"
    >
      <p class="rounded-lg bg-overlay px-6 py-3 text-base font-medium text-accent shadow-popover">Drop to open file</p>
    </div>

    <QuickOpenPalette />
    <CodeTabs />
    <TabContent ref="content" class="min-h-0 flex-1" />
    <StatusBar />
    <CloseDialog />
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, useTemplateRef, watchPostEffect } from 'vue';
import { notify } from '@apackdev/sdk/fe';
import { useExternalFileDrag } from '@apackdev/ui/composables/useExternalFileDrag';
import { useState } from '#generated/fe.ts';
import { setEditorSelectionGetter } from '../state.ts';
import CloseDialog from './CloseDialog.vue';
import CodeTabs from './CodeTabs.vue';
import QuickOpenPalette from './QuickOpenPalette.vue';
import StatusBar from './StatusBar.vue';
import TabContent from './TabContent.vue';

const { send, child } = useState('code');

// A terminal ask of this window's that was not done is told here, the one place drawn whenever the surface is: the
// system answers it to this window alone. One that ended while the surface was not shown is told as it is shown.
const { state: terminals, send: sendTerminal } = useState(() => child('terminal'));
watchPostEffect(() => {
  const told = terminals.value?.data.failures ?? [];
  if (told.length === 0) return;
  for (const failure of told) notify({ kind: 'error', title: 'Terminal error', text: failure.message });
  sendTerminal({ type: 'terminal.FAILURES_TOLD', told });
});

/** Files that have nothing to show here, by what their names end in */
const NOTHING_TO_SHOW = new Set(
  (
    'mp3 wav ogg flac aac m4a mp4 avi mov mkv webm wmv zip tar gz bz2 rar 7z dmg iso exe dll so dylib bin o a pdf doc docx '
    + 'xls xlsx ppt pptx ttf otf woff woff2 eot sqlite db mdb'
  ).split(' '),
);
const isShown = (name: string) => !NOTHING_TO_SHOW.has(name.split('.').at(-1)!.toLowerCase());

const { isDragging, onDragEnter, onDragLeave, onDrop } = useExternalFileDrag({
  // What a file is called is told of some kinds alone before it is dropped, and any other may be one to open
  accept: ({ items }) =>
    [...items].some((item) => {
      const name = item.kind === 'file' && item.type ? item.getAsFile()?.name : undefined;
      return item.kind === 'file' && (!name || isShown(name));
    }),
  onDrop: (event) => {
    const paths = [...(event.dataTransfer?.files ?? [])].map((file) => window.electronAPI?.fileUtils?.getPathForFile(file) ?? '');
    const opened = paths.filter((path) => path && isShown(path));
    if (opened.length === 0) return;
    // An editor under it would take the text of the file
    event.preventDefault();
    event.stopPropagation();
    for (const path of opened) send({ type: 'OPEN_FILE', path });
  },
});

// What is selected is what a search begins with
const content = useTemplateRef('content');
onMounted(() =>
  setEditorSelectionGetter(() => {
    const editor = content.value?.editor;
    const selection = editor?.getSelection();
    return (selection && editor?.getModel()?.getValueInRange(selection)) ?? '';
  }),
);
onUnmounted(() => setEditorSelectionGetter(null));
</script>
