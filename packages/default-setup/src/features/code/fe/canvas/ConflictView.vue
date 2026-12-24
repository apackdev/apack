<template>
  <!-- A conflicted file as its three sides, in place of the markers git wrote into one file -->
  <div class="flex h-full flex-col bg-surface" data-testid="conflict-view">
    <div class="flex shrink-0 items-center gap-2 border-b border-line px-3 py-1.5 text-sm text-fg">
      <span class="min-w-0 flex-1">Both sides changed {{ path }}. Take one side, or edit the file and stage it.</span>
      <Button size="sm" data-testid="take-ours" @click="emit('resolve', 'ours')">Take ours</Button>
      <Button size="sm" data-testid="take-theirs" @click="emit('resolve', 'theirs')">Take theirs</Button>
    </div>
    <div class="grid min-h-0 flex-1 grid-cols-3 divide-x divide-line">
      <div v-for="side in sides" :key="side.label" class="flex min-h-0 flex-col">
        <div class="shrink-0 border-b border-line px-3 py-1 text-xs text-fg-subtle">{{ side.label }}</div>
        <pre v-if="side.content !== null" class="flex-1 overflow-auto whitespace-pre p-3 font-mono text-xs text-fg">{{ side.content }}</pre>
        <p v-else class="flex-1 p-3 text-xs text-fg-subtle">This side deleted the file.</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import Button from '@apackdev/ui/design/Button';

const props = defineProps<{
  path: string;
  conflict: { base: string | null; ours: string | null; theirs: string | null };
}>();

const emit = defineEmits<{ resolve: [side: 'ours' | 'theirs'] }>();

/** Ours, then what both started from, then theirs: the way a merge reads, left to right */
const sides = computed(() => [
  { label: 'Ours', content: props.conflict.ours },
  { label: 'Both started from', content: props.conflict.base },
  { label: 'Theirs', content: props.conflict.theirs },
]);
</script>
