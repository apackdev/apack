<template>
  <button
    type="button"
    :aria-current="current || undefined"
    class="flex min-h-7 w-full min-w-0 items-center gap-2 rounded px-2 py-1 text-left text-sm transition-colors duration-fast disabled:cursor-not-allowed disabled:opacity-50"
    :class="current ? 'bg-selected text-fg' : 'text-fg-muted enabled:hover:bg-hover enabled:hover:text-fg'"
  >
    <slot name="icon"><component :is="icon" v-if="icon" :size="14" class="shrink-0" aria-hidden="true" /></slot>
    <span class="min-w-0 flex-1 truncate"><slot /></span>
    <span v-if="$slots.after" class="flex shrink-0 items-center gap-2 text-xs" :class="current ? 'text-fg-muted' : 'text-fg-subtle'">
      <slot name="after" />
    </span>
  </button>
</template>

<script setup lang="ts">
import type { Component } from 'vue';

/** A row of a list that is pressed, to open what it names or to choose it. What is pressed apart from it goes beside it */
defineProps<{
  icon?: Component;
  /** It is the one that is open, or chosen */
  current?: boolean;
}>();

defineSlots<{
  /** What it is called. A second line is an element of its own */
  default(): unknown;
  /** In place of the icon: a picture, a dot of its colour */
  icon?(): unknown;
  /** At its end, and part of it: a count, a date */
  after?(): unknown;
}>();
</script>
