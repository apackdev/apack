<template>
  <div class="overflow-hidden" :style="{ height: `${height}px` }">
    <Editor
      ref="editor"
      :value="content.text"
      :language="fileName ? getLanguageFromPath(fileName) : content.language"
      :options="FILE_OPTIONS"
      :label="fileName ?? 'Code'"
      @update:value="$emit('update', $event)"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, useTemplateRef, watch } from 'vue';
import Editor from '@apackdev/ui/design/CodeEditor';
import { getLanguageFromPath } from '@apackdev/ui/monaco/languages';
import { FILE_OPTIONS } from '@apackdev/ui/monaco/options';
import type { CodeContent } from '#features/library/be/types.ts';

defineProps<{
  content: CodeContent;
  fileName?: string;
}>();

defineEmits<{
  update: [content: string];
}>();

const MIN_HEIGHT = 320;

// As tall as its text, so that the page scrolls and not the section
const height = ref(MIN_HEIGHT);
const editor = useTemplateRef('editor');
watch(
  () => editor.value?.editor,
  (made) => {
    if (!made) return;
    const fit = () => {
      height.value = Math.max(MIN_HEIGHT, made.getContentHeight());
    };
    made.onDidContentSizeChange(fit);
    fit();
  },
);
</script>
