<template>
  <ActivityCard v-model:open="open" :label="label" :icon="Brain" :busy="isThinking" :follows="isThinking ? content : undefined">
    <p class="whitespace-pre-wrap break-words px-3 py-2 text-sm leading-relaxed text-fg-muted">{{ content }}</p>
  </ActivityCard>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { Brain } from 'lucide-vue-next';
import ActivityCard from './ActivityCard.vue';

const props = withDefaults(
  defineProps<{
    content: string;
    label: string;
    state: 'streaming' | 'done';
    defaultOpen?: boolean;
  }>(),
  { defaultOpen: true },
);

const open = ref(props.defaultOpen);
const isThinking = computed(() => props.state === 'streaming');
</script>
