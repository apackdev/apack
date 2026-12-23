<template>
  <CodeEditor ref="frame" :value="text" :label="label" :options="OPTIONS" @update:value="text = $event" />
</template>

<script setup lang="ts">
// Text that isn't Markdown, as it stands in its file
import { useTemplateRef } from 'vue';
import { usePageCommands } from '@apackdev/sdk/fe';
import CodeEditor, { type CodeEditorProps } from '@apackdev/ui/design/CodeEditor';

const text = defineModel<string>({ required: true });
defineProps<{ label: string }>();

const OPTIONS: CodeEditorProps['options'] = {
  lineNumbers: 'off',
  glyphMargin: false,
  folding: false,
  lineDecorationsWidth: 0,
  lineNumbersMinChars: 0,
  renderLineHighlight: 'none',
};

const frame = useTemplateRef('frame');
usePageCommands({ find: () => void frame.value?.editor?.getAction('actions.find')?.run() });
defineExpose({
  /** Whether it can be typed in yet */
  isReady: () => frame.value?.editor !== undefined,
  focus: () => frame.value?.editor?.focus(),
});
</script>
