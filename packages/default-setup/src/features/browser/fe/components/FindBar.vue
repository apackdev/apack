<template>
  <div
    role="presentation"
    class="flex shrink-0 items-center gap-1 border-b border-line px-2 py-1"
    @keydown.esc.capture.prevent.stop="emit('close')"
  >
    <SearchBox
      ref="field"
      v-model="text"
      label="Find in page"
      size="sm"
      @keydown.enter.prevent="look($event.shiftKey ? 'previous' : 'next')"
    >
      <template #after>
        <span v-if="text && found" class="shrink-0 px-1 text-xs tabular-nums text-fg-muted" aria-live="polite">
          {{ found.of === 0 ? 'No results' : `${found.at} of ${found.of}` }}
        </span>
      </template>
    </SearchBox>
    <IconButton :icon="ChevronUp" label="Previous" size="sm" shortcut="shift+enter" :disabled="!text" @click="look('previous')" />
    <IconButton :icon="ChevronDown" label="Next" size="sm" shortcut="enter" :disabled="!text" @click="look('next')" />
    <IconButton :icon="X" label="Close" size="sm" shortcut="escape" class="ml-auto" @click="emit('close')" />
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref, useTemplateRef, watch } from 'vue';
import { ChevronDown, ChevronUp, X } from 'lucide-vue-next';
import type { BrowserPage } from '@apackdev/sdk/fe';
import IconButton from '@apackdev/ui/design/IconButton';
import SearchBox from '@apackdev/ui/design/SearchBox';

defineProps<{ found: BrowserPage['found'] | undefined }>();

const emit = defineEmits<{
  /** From the start of the page, or a step on from the place that is marked. '' for nothing any more */
  find: [text: string, step?: 'next' | 'previous'];
  close: [];
}>();

const text = ref('');
watch(text, () => emit('find', text.value));

function look(step: 'next' | 'previous') {
  if (text.value) emit('find', text.value, step);
}

const field = useTemplateRef('field');
function focus() {
  field.value?.focus();
  field.value?.select();
}
onMounted(focus);
defineExpose({ focus });
</script>
