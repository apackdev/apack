<template>
  <!-- eslint-disable-next-line vuejs-accessibility/no-static-element-interactions -- Escape, whichever of them has the focus -->
  <div
    role="search"
    :aria-label="label"
    class="flex flex-wrap items-center justify-end gap-0.5"
    @keydown.esc.capture.prevent.stop="emit('close')"
  >
    <div class="min-w-40 flex-1">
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
            {{ of === 0 ? none : `${at} of ${of}${more ? '+' : ''}` }}
          </span>
        </template>
      </SearchBox>
    </div>
    <div class="flex items-center gap-0.5">
      <IconButton
        v-if="matchCase !== undefined"
        :icon="CaseSensitive"
        label="Match case"
        size="sm"
        :pressed="matchCase"
        @click="emit('update:matchCase', !matchCase)"
      />
      <IconButton
        v-for="{ icon, name, to } in newestFirst ? FROM_THE_NEWEST : FROM_THE_TOP"
        :key="name"
        :icon="icon"
        :label="name"
        size="sm"
        :shortcut="KEYS[to]"
        :disabled="!of"
        @click="step(to)"
      />
      <IconButton :icon="X" label="Close" size="sm" shortcut="escape" @click="emit('close')" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { useTemplateRef } from 'vue';
import { CaseSensitive, ChevronDown, ChevronUp, X } from 'lucide-vue-next';
import IconButton from './IconButton.vue';
import SearchBox from './SearchBox.vue';

const KEYS = { next: 'enter', previous: 'shift+enter' } as const;
/** What leads up and down from the place that is marked */
const FROM_THE_TOP = [
  { icon: ChevronUp, name: 'Previous', to: 'previous' },
  { icon: ChevronDown, name: 'Next', to: 'next' },
] as const;
const FROM_THE_NEWEST = [
  { icon: ChevronUp, name: 'Older', to: 'next' },
  { icon: ChevronDown, name: 'Newer', to: 'previous' },
] as const;

/** Finds words in what is shown: goes from place to place, and says at which it is */
const props = withDefaults(
  defineProps<{
    modelValue: string;
    /** What it looks through: `Find in page` */
    label: string;
    /** In how many places the words are, and which of them is marked, from 1. Left out until it is known */
    of?: number;
    at?: number;
    /** There are more places than that, or may be: these are the ones that were counted */
    more?: boolean;
    /** What is said where the words are nowhere, for a search that didn't look through everything */
    none?: string;
    /** Whether capitals have to be where they are written. Left out where that can't be asked for */
    matchCase?: boolean;
    /** The first place is the newest, at the end, and the next one is above it: for what goes on being written, such as a terminal */
    newestFirst?: boolean;
  }>(),
  { none: 'No results', matchCase: undefined },
);

const emit = defineEmits<{
  'update:modelValue': [text: string];
  'update:matchCase': [matchCase: boolean];
  step: [to: 'next' | 'previous'];
  close: [];
}>();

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
