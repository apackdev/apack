<template>
  <Tooltip :text="`${head} → ${base}`" repeats>
    <span class="flex min-w-0 items-center gap-1 text-xs text-fg-subtle">
      <GitBranch :size="11" class="shrink-0" aria-hidden="true" />
      <span class="truncate text-fg-muted">{{ head }}</span>
      <ArrowRight :size="11" class="shrink-0" role="img" aria-label="into" />
      <span class="truncate">{{ base }}</span>
    </span>
  </Tooltip>
</template>

<script setup lang="ts">
import { ArrowRight, GitBranch } from 'lucide-vue-next';
import Tooltip from '@apackdev/ui/design/Tooltip';

/** The branch whose changes are shown, and the one they would be merged into */
defineProps<{ head: string; base: string }>();
</script>
