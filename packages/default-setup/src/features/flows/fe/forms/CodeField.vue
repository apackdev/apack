<template>
  <div class="flex min-w-0 flex-col gap-1">
    <div class="flex items-center gap-1">
      <h4 class="min-w-0 flex-1 text-sm font-medium text-fg">{{ label }}</h4>
      <IconButton :icon="Maximize2" label="Write it in a larger window" size="sm" @click="isLarge = true" />
    </div>
    <CodeEditor
      v-if="!isLarge"
      :value="value"
      :label="label"
      :libs="libs"
      :options="{ lineNumbers: 'off', folding: false }"
      class="overflow-hidden rounded-md border border-line-strong"
      :class="isShort ? 'h-20' : 'h-64'"
      @update:value="emit('update:value', $event)"
    />
    <p class="text-xs text-fg-subtle"><slot /></p>
    <Dialog v-model:open="isLarge" :title="label" size="full">
      <CodeEditor
        :value="value"
        :label="label"
        :libs="libs"
        class="h-full overflow-hidden rounded-md border border-line-strong"
        @update:value="emit('update:value', $event)"
      />
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import CodeEditor from '@apackdev/ui/design/CodeEditor';
import Dialog from '@apackdev/ui/design/Dialog';
import IconButton from '@apackdev/ui/design/IconButton';
import type { ScriptLibs } from '@apackdev/ui/monaco/scripts';
import { Maximize2 } from 'lucide-vue-next';

/** Code that is written in a step, beside the flow or in a window of its own */
defineProps<{ label: string; value: string; libs?: ScriptLibs; isShort?: boolean }>();
const emit = defineEmits<{ 'update:value': [code: string] }>();
defineSlots<{ /** What it can read, and what becomes of what it returns */ default(): unknown }>();

const isLarge = ref(false);
</script>
