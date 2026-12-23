<template>
  <div class="flex min-w-0 flex-wrap items-start justify-between gap-x-6 gap-y-2">
    <div class="min-w-0 flex-1 basis-64">
      <p class="text-sm font-medium text-fg">{{ label }}</p>
      <p v-if="help" class="max-w-prose text-xs text-fg-subtle">{{ help }}</p>
    </div>
    <div class="flex shrink-0 items-center gap-2"><slot /></div>
  </div>
</template>

<script setup lang="ts">
/** Something that can be done, in words, with the button that does it */
defineProps<{ label: string; help?: string }>();

defineSlots<{ /** Its button, or two */ default?(): unknown }>();
</script>
