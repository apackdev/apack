<template>
  <LoaderCircle v-if="!label" :size="SIZES[size]" class="shrink-0 animate-spin" aria-hidden="true" />
  <span v-else role="status" class="inline-flex shrink-0">
    <LoaderCircle :size="SIZES[size]" class="animate-spin" aria-hidden="true" />
    <span class="sr-only">{{ label }}</span>
  </span>
</template>

<script setup lang="ts">
import { LoaderCircle } from 'lucide-vue-next';

const SIZES = { sm: 12, md: 16, lg: 24 };

withDefaults(
  defineProps<{
    /** What is being waited for, said to a screen reader. Left out where the words beside the spinner say it */
    label?: string;
    size?: keyof typeof SIZES;
  }>(),
  { label: undefined, size: 'md' },
);
</script>
