<template>
  <FindBar
    v-if="search.isOpen"
    ref="bar"
    label="Find in text"
    class="absolute right-4 top-2 z-panel w-80 max-w-[calc(100%-32px)] rounded-lg border border-line-strong bg-overlay p-1 shadow-popover"
    :model-value="search.query"
    :at="search.currentIndex + 1"
    :of="search.matches.length"
    @update:model-value="look({ query: $event })"
    @step="look({ step: $event === 'next' ? 1 : -1 })"
    @close="close"
  />
</template>

<script setup lang="ts">
import { nextTick, useTemplateRef } from 'vue';
import type { Editor } from '@tiptap/core';
import FindBar from '../../design/FindBar.vue';
import { useExtensionState } from './composables/useExtensionState.ts';
import { searchKey, type SearchMeta } from './extensions/internal/search.ts';
import { onEditor } from './internal/on-editor.ts';

/** Finds words in the text of an editor, over its corner. The keys that open it are the editor's own (`extensions/search.ts`) */
const props = defineProps<{ editor: Editor }>();

const search = useExtensionState(props.editor, searchKey);
const bar = useTemplateRef('bar');

onEditor(props.editor, 'transaction', async ({ transaction }) => {
  const meta: SearchMeta | undefined = transaction.getMeta(searchKey);
  if (!meta || !('open' in meta)) return;
  await nextTick();
  bar.value?.focus();
});

const tell = (meta: SearchMeta) => props.editor.view.dispatch(props.editor.state.tr.setMeta(searchKey, meta));

function look(meta: SearchMeta) {
  tell(meta);
  props.editor.view.dom.querySelector('.search-highlight-current')?.scrollIntoView({ block: 'center' });
}

function close() {
  tell({ close: true });
  props.editor.commands.focus();
}

defineExpose({ open: () => tell({ open: true }) });
</script>
