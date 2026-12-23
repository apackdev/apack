<template>
  <div class="w-[480px] max-w-full overflow-hidden rounded-lg border border-line bg-surface text-xs">
    <div class="space-y-3 p-3">
      <div>
        <p class="flex items-baseline justify-between gap-3">
          <span class="text-base font-medium tabular-nums" :class="fullness.text">{{ window.percentage }}%</span>
          <span v-if="model" class="truncate text-fg-subtle">{{ model }}</span>
        </p>
        <p class="mt-0.5 tabular-nums text-fg-muted">{{ formatTokens(window.tokens) }} of {{ formatTokens(window.max) }} tokens used</p>
      </div>
      <div class="flex h-2 gap-px overflow-hidden rounded-full bg-hover">
        <template v-if="window.categories">
          <div
            v-for="({ name, percentage }, index) in window.categories"
            :key="name"
            :class="colorAt(index)"
            :style="{ width: `${percentage}%` }"
          />
        </template>
        <div v-else :class="fullness.bar" :style="{ width: `${window.percentage}%` }" />
      </div>
      <ul v-if="window.categories" class="space-y-1.5">
        <li v-for="({ name, tokens, percentage }, index) in window.categories" :key="name" class="flex items-center gap-2">
          <span class="h-2 w-2 shrink-0 rounded-sm" :class="colorAt(index)" />
          <span class="truncate text-fg">{{ name }}</span>
          <span class="ml-auto tabular-nums text-fg-muted">{{ formatTokens(tokens) }}</span>
          <span class="w-12 text-right tabular-nums text-fg-subtle">{{ percentage.toFixed(1) }}%</span>
        </li>
      </ul>
    </div>

    <Disclosure v-for="{ title, items } in window.lists" :key="title" :label="title" class="border-t border-line">
      <template #about>{{ items.length }}</template>
      <ul class="space-y-1.5 px-3 pb-3 pt-1">
        <li v-for="{ name, tokens } in items" :key="name" class="flex items-center gap-2">
          <PathText v-if="name.includes('/')" :path="name" class="text-fg" />
          <span v-else class="truncate text-fg">{{ name }}</span>
          <span class="ml-auto shrink-0 tabular-nums text-fg-muted">{{ formatTokens(tokens) }}</span>
        </li>
      </ul>
    </Disclosure>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import Disclosure from '@apackdev/ui/design/Disclosure';
import type { ContextWindow } from '#features/agents/be/types.ts';
import { formatTokens } from '#features/agents/words.ts';
import PathText from './PathText.vue';

/** How much of what its model can hold a conversation has filled, and with what where its agent says */
const { window } = defineProps<{
  window: ContextWindow;
  model?: string;
}>();

const fullness = computed(() => {
  if (window.percentage >= 90) return { text: 'text-danger', bar: 'bg-danger' };
  if (window.percentage >= 75) return { text: 'text-warning', bar: 'bg-warning' };
  return { text: 'text-fg', bar: 'bg-accent' };
});

const COLORS = ['bg-tag-9', 'bg-tag-1', 'bg-tag-6', 'bg-tag-4', 'bg-tag-2', 'bg-tag-7', 'bg-tag-3', 'bg-tag-8', 'bg-tag-5'];
const colorAt = (index: number) => COLORS[index % COLORS.length];
</script>
