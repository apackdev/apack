<template>
  <div class="file-rich-text h-full overflow-auto bg-surface">
    <TiptapEditor
      ref="tiptap"
      mode="editor"
      show-gutter
      class="ml-2 h-full p-4"
      :model-value="file?.data.text?.text ?? ''"
      @update:model-value="(text) => send({ type: 'TYPED', text })"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue';
import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';
import { useState } from '#generated/fe.ts';

/** A file of Markdown, edited as what it says */
const props = defineProps<{ /** Its tab's */ id: string }>();

const { child } = useState('code');
const { state: file, send } = useState(() => child('file', props.id));
const tiptap = useTemplateRef('tiptap');

// It has no lines, so what the line holds is looked for
const place = computed(() => file.value?.data.goTo);
watch(
  [place, () => tiptap.value?.editor],
  ([to, editor]) => {
    if (!to || !editor) return;
    const sought = to.text?.trim();
    let found: number | undefined;
    if (sought) {
      editor.state.doc.descendants((node, at) => {
        if (found !== undefined) return false;
        const within = node.text?.indexOf(sought) ?? -1;
        if (within >= 0) found = at + within;
      });
    }
    if (found !== undefined) editor.chain().setTextSelection(found).focus().scrollIntoView().run();
    send({ type: 'WENT' });
  },
  { immediate: true, flush: 'post' },
);
</script>

<style scoped>
/* Room for the gutter, in the editor's own markup */
.file-rich-text :deep(.ProseMirror) {
  padding-left: 2.4rem;
}

.file-rich-text :deep(.block-drop-indicator) {
  left: 2.4rem;
}
</style>
