<template>
  <ActivityCard v-model:open="open" :label="title" :icon="Brain" :busy="isThinking" :follows="isThinking ? content : undefined">
    <p class="whitespace-pre-wrap break-words px-3 py-2 text-sm leading-relaxed text-fg-muted">{{ content }}</p>
  </ActivityCard>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { Brain } from 'lucide-vue-next';
import { formatDuration } from '@apackdev/ui/format';
import ActivityCard from './ActivityCard.vue';

const props = withDefaults(
  defineProps<{
    content: string;
    /** What is said of it, in place of how long it took */
    label?: string;
    state: 'streaming' | 'done';
    /** How long it took, where that is known */
    durationMs?: number;
    defaultOpen?: boolean;
  }>(),
  { label: undefined, durationMs: undefined, defaultOpen: true },
);

const open = ref(props.defaultOpen);
const isThinking = computed(() => props.state === 'streaming');
const title = computed(() => {
  if (props.label) return props.label;
  if (isThinking.value) return 'Thinking';
  return props.durationMs === undefined ? 'Thought' : `Thought for ${formatDuration(props.durationMs)}`;
});
</script>
