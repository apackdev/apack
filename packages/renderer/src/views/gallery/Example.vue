<template>
  <section :aria-labelledby="id" class="min-w-0 rounded-md border border-line p-4" :class="wide && 'col-span-2'">
    <h3 :id="id" class="mb-3 font-mono text-xs text-fg-muted">{{ of }}</h3>
    <div :class="stacked ? 'flex flex-col gap-3' : 'flex flex-wrap items-center gap-2'"><slot /></div>
  </section>
</template>

<script setup lang="ts">
import { useId } from 'vue';

defineProps<{
  /** What it is an example of: a component, by the name it is imported as */
  of: string;
  /** Across the page */
  wide?: boolean;
  /** One thing under another */
  stacked?: boolean;
}>();

const id = useId();
</script>
