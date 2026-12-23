<template>
  <div class="overflow-hidden" :style="{ height: containerHeight + 'px' }">
    <UnifiedMonacoEditor
      :model-value="content.text"
      :language="resolvedLanguage"
      preset="codeEditor"
      :options="{ scrollbar: { alwaysConsumeMouseWheel: false } }"
      @update:model-value="emit('update', $event)"
      @mount="handleMount"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { editor, IDisposable } from 'monaco-editor';
import UnifiedMonacoEditor from '@apackdev/ui/components/UnifiedMonacoEditor';
import { getLanguageFromPath } from '@apackdev/ui/components/monaco-config';
import type { CodeContent } from '#features/library/be/types.ts';

const MIN_HEIGHT = 320; // 20rem

const props = defineProps<{
  content: CodeContent;
  fileName?: string;
}>();

const emit = defineEmits<{
  update: [content: string];
}>();

const containerHeight = ref(MIN_HEIGHT);
let sizeChangeDisposable: IDisposable | null = null;

const resolvedLanguage = computed(() => {
  if (props.fileName) return getLanguageFromPath(props.fileName);
  return props.content.language || 'plaintext';
});

const handleMount = (editorInstance: editor.IStandaloneCodeEditor) => {
  const updateHeight = () => {
    const contentHeight = editorInstance.getContentHeight();
    containerHeight.value = Math.max(MIN_HEIGHT, contentHeight);
  };

  sizeChangeDisposable = editorInstance.onDidContentSizeChange(updateHeight);
  updateHeight();
};

onBeforeUnmount(() => {
  sizeChangeDisposable?.dispose();
  sizeChangeDisposable = null;
});
</script>
