<template>
  <div
    class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 text-sm"
    :class="[TONES[tone], inset ? 'rounded-md' : 'border-b border-line']"
    :role="tone === 'danger' ? 'alert' : undefined"
  >
    <div class="min-w-0 break-words"><slot /></div>
    <slot name="actions" />
  </div>
</template>

<script setup lang="ts">
/** What there is to know of a page, or what went wrong with it: a line over the page, or a box among what is on it */
defineProps<{
  tone: 'info' | 'warning' | 'danger';
  /** It stands among other things on the page, and not from edge to edge */
  inset?: boolean;
}>();

defineSlots<{
  default(): unknown;
  /** What can be done about it, after the words: a small button or two */
  actions?(): unknown;
}>();

const TONES = {
  info: 'bg-info/10 text-info',
  warning: 'bg-warning/10 text-warning',
  danger: 'bg-danger/10 text-danger',
};
</script>
