<template>
  <div class="h-full overflow-auto bg-surface">
    <TiptapEditor
      ref="tiptap"
      mode="editor"
      show-gutter
      class="ml-2 h-full p-4"
      :label="name"
      :model-value="file?.data.text?.text ?? ''"
      @update:model-value="(text) => send({ type: 'TYPED', text })"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue';
import { focusUnlessCovered } from '@apackdev/sdk/fe';
import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';
import { useState } from '#generated/fe.ts';

/** A file of Markdown, edited as what it says */
const props = defineProps<{
  /** Its tab's */
  id: string;
  name: string;
}>();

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
    if (found !== undefined) {
      editor.chain().setTextSelection(found).scrollIntoView().run();
      focusUnlessCovered(() => editor.commands.focus());
    }
    send({ type: 'WENT' });
  },
  { immediate: true, flush: 'post' },
);
</script>
