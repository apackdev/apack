<template>
  <!-- eslint-disable-next-line vuejs-accessibility/no-static-element-interactions -- Escape, whichever of them has the focus -->
  <div role="search" :aria-label="label" class="flex items-center gap-0.5" @keydown.esc.capture.prevent.stop="emit('close')">
    <SearchBox
      ref="field"
      size="sm"
      :label="label"
      :model-value="modelValue"
      @update:model-value="emit('update:modelValue', $event)"
      @keydown.enter.prevent="step($event.shiftKey ? 'previous' : 'next')"
    >
      <template #after>
        <span v-if="modelValue && of !== undefined" class="shrink-0 px-1 text-xs tabular-nums text-fg-muted" aria-live="polite">
          {{ of === 0 ? 'No results' : `${at} of ${of}` }}
        </span>
      </template>
    </SearchBox>
    <IconButton :icon="ChevronUp" label="Previous" size="sm" shortcut="shift+enter" :disabled="!of" @click="step('previous')" />
    <IconButton :icon="ChevronDown" label="Next" size="sm" shortcut="enter" :disabled="!of" @click="step('next')" />
    <IconButton :icon="X" label="Close" size="sm" shortcut="escape" @click="emit('close')" />
  </div>
</template>

<script setup lang="ts">
import { useTemplateRef } from 'vue';
import { ChevronDown, ChevronUp, X } from 'lucide-vue-next';
import IconButton from './IconButton.vue';
import SearchBox from './SearchBox.vue';

/** Finds words in what is shown: goes from place to place, and says at which it is */
const props = defineProps<{
  modelValue: string;
  /** What it looks through: `Find in page` */
  label: string;
  /** In how many places the words are, and which of them is marked, from 1. Left out until it is known */
  of?: number;
  at?: number;
}>();

const emit = defineEmits<{ 'update:modelValue': [text: string]; step: [to: 'next' | 'previous']; close: [] }>();

function step(to: 'next' | 'previous') {
  if (props.of) emit('step', to);
}

const field = useTemplateRef('field');
defineExpose({
  /** To write in it, over what it has */
  focus() {
    field.value?.focus();
    field.value?.select();
  },
});
</script>
