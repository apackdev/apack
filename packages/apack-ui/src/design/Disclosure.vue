<template>
  <div class="min-w-0">
    <button
      type="button"
      :aria-label="label"
      :aria-describedby="$slots.about && aboutId"
      :aria-expanded="open"
      class="flex h-8 w-full min-w-0 items-center gap-2 px-3 text-left text-sm text-fg transition-colors duration-fast hover:bg-hover"
      @click="open = !open"
    >
      <ChevronRight
        :size="14"
        class="shrink-0 text-fg-subtle transition-transform duration-fast"
        :class="open && 'rotate-90'"
        aria-hidden="true"
      />
      <Spinner v-if="busy" size="sm" class="mx-px text-fg-muted" />
      <component :is="icon" v-else-if="icon" :size="14" class="shrink-0 text-fg-muted" aria-hidden="true" />
      <span class="truncate">{{ label }}</span>
      <span v-if="$slots.about" :id="aboutId" class="ml-auto flex min-w-0 items-center gap-2 pl-4 text-xs text-fg-muted">
        <slot name="about" />
      </span>
    </button>
    <slot v-if="open" />
  </div>
</template>

<script setup lang="ts">
import { useId, type Component } from 'vue';
import { ChevronRight } from 'lucide-vue-next';
import Spinner from './Spinner.vue';

/** A row that shows what is under it, and hides it again. What is under it is drawn only while it is open */
defineProps<{
  label: string;
  icon?: Component;
  /** What it stands for is still going on, which a spinner says in place of the icon */
  busy?: boolean;
}>();

const open = defineModel<boolean>('open', { default: false });

const aboutId = useId();

defineSlots<{
  default(): unknown;
  /** At the end of the row, and part of it: a count, the last thing that happened */
  about?(): unknown;
}>();
</script>
