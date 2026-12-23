<template>
  <!-- It moves while an agent is at work -->
  <span class="relative inline-flex h-2 w-2 shrink-0" role="img" :aria-label="state?.label" :title="state?.label">
    <span
      class="h-full w-full rounded-full transition-colors"
      :class="state?.busy ? 'mosaic-dot' : !state && 'bg-fg-subtle'"
      :style="state && !state.busy ? { backgroundColor: state.color } : undefined"
    />
    <span v-if="state?.busy" class="mosaic-glow absolute inset-0 scale-[2] rounded-full" />
  </span>
</template>

<script setup lang="ts">
import type { ChatStateConfig } from '#generated/types.ts';

/** What goes on in a thread, as a dot of its colour. Nothing the settings know has a grey one and no name */
defineProps<{ state: Readonly<ChatStateConfig> | undefined }>();
</script>
