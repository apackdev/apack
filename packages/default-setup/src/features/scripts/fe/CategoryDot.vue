<template>
  <span class="inline-block h-2 w-2 shrink-0 rounded-full" :class="DOTS[tag]" aria-hidden="true" />
</template>

<script setup lang="ts">
import type { TagNumber } from '@apackdev/ui/design/Badge';

/** A category's colour, beside its name */
defineProps<{ tag: TagNumber }>();

const DOTS: Record<TagNumber, string> = {
  1: 'bg-tag-1',
  2: 'bg-tag-2',
  3: 'bg-tag-3',
  4: 'bg-tag-4',
  5: 'bg-tag-5',
  6: 'bg-tag-6',
  7: 'bg-tag-7',
  8: 'bg-tag-8',
  9: 'bg-tag-9',
};
</script>
