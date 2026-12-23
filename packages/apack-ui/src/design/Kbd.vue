<template>
  <span class="inline-flex shrink-0 items-center gap-0.5">
    <kbd
      v-for="(key, index) in shortcutKeys(shortcut)"
      :key="index"
      class="inline-flex h-4 min-w-4 items-center justify-center rounded border border-line-strong bg-raised px-1 font-sans text-2xs text-fg-muted"
      >{{ key }}</kbd
    >
  </span>
</template>

<script setup lang="ts">
import { shortcutKeys, type Shortcut } from '@apackdev/sdk/utils/pure';

defineProps<{ shortcut: Shortcut }>();
</script>
