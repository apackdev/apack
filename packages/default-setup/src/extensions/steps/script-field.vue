<template>
  <div class="overflow-hidden border rounded-md border-neutral-700" :style="{ height }">
    <CodeEditor :value="value" :libs="libs" :options="OPTIONS" :label="label" @update:value="$emit('update:value', $event)" />
  </div>
</template>

<script setup lang="ts">
import CodeEditor from '@apackdev/ui/design/CodeEditor';
import type { EditorOptions } from '@apackdev/ui/monaco/options';
import { useDslLibs, type ScriptParams } from '@apackdev/ui/monaco/scripts';

/** The code a step runs, in a field of its form */
const props = defineProps<{
  value: string;
  /** What is in the code's `params`. A type of the flow's is named `_dsl.<type>` (`defs/action.ts`). */
  params: ScriptParams;
  label: string;
  height: string;
}>();

defineEmits<{ 'update:value': [value: string] }>();

const OPTIONS: EditorOptions = { lineNumbers: 'off', glyphMargin: false, folding: false, lineDecorationsWidth: 8, lineNumbersMinChars: 0 };

const libs = useDslLibs('action', () => props.params);
</script>
