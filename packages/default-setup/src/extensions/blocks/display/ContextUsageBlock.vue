<template>
  <div class="w-[480px] max-w-full overflow-hidden rounded-lg border border-line bg-surface text-xs">
    <div class="space-y-3 p-3">
      <div>
        <p class="flex items-baseline justify-between gap-3">
          <span class="text-base font-medium tabular-nums" :class="fullness">{{ data.percentage }}%</span>
          <span class="truncate text-fg-subtle">{{ data.model || '—' }}</span>
        </p>
        <p class="mt-0.5 tabular-nums text-fg-muted">{{ tokens(data.totalTokens) }} of {{ tokens(data.maxTokens) }} tokens used</p>
      </div>
      <div class="flex h-2 gap-px overflow-hidden rounded-full bg-hover">
        <div v-for="{ name, percentage } in used" :key="name" :class="colorOf(name)" :style="{ width: `${percentage}%` }" />
      </div>
      <ul class="space-y-1.5">
        <li v-for="category in used" :key="category.name" class="flex items-center gap-2">
          <span class="h-2 w-2 shrink-0 rounded-sm" :class="colorOf(category.name)" />
          <span class="truncate text-fg">{{ category.name }}</span>
          <span class="ml-auto tabular-nums text-fg-muted">{{ tokens(category.tokens) }}</span>
          <span class="w-12 text-right tabular-nums text-fg-subtle">{{ category.percentage.toFixed(1) }}%</span>
        </li>
      </ul>
    </div>

    <Disclosure v-if="data.memoryFiles?.length" label="Memory files" class="border-t border-line">
      <template #about>{{ data.memoryFiles.length }}</template>
      <ul class="space-y-1.5 px-3 pb-3 pt-1">
        <li v-for="file in data.memoryFiles" :key="file.path" class="flex items-center gap-2">
          <span class="w-14 shrink-0 text-fg-subtle">{{ file.type }}</span>
          <Tooltip :text="file.path" repeats>
            <span class="truncate font-mono text-fg">{{ endOf(file.path) }}</span>
          </Tooltip>
          <span class="ml-auto shrink-0 tabular-nums text-fg-muted">{{ tokens(file.tokens) }}</span>
        </li>
      </ul>
    </Disclosure>
    <Disclosure v-if="data.skills?.length" label="Skills" class="border-t border-line">
      <template #about>{{ data.skills.length }}</template>
      <ul class="space-y-1.5 px-3 pb-3 pt-1">
        <li v-for="skill in data.skills" :key="skill.name" class="flex items-center gap-2">
          <span class="truncate text-fg">{{ skill.name }}</span>
          <span class="ml-auto shrink-0 tabular-nums text-fg-muted">{{ tokens(skill.tokens) }}</span>
        </li>
      </ul>
    </Disclosure>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import Disclosure from '@apackdev/ui/design/Disclosure';
import Tooltip from '@apackdev/ui/design/Tooltip';

/** How full an agent's context window is, and with what */
const props = defineProps<{
  data: {
    model: string;
    totalTokens: number;
    maxTokens: number;
    percentage: number;
    categories: { name: string; tokens: number; percentage: number }[];
    memoryFiles?: { type: string; path: string; tokens: number }[];
    skills?: { name: string; source: string; tokens: number }[];
  };
}>();

const used = computed(() => props.data.categories.filter(({ name }) => name !== 'Free space' && name !== 'Autocompact buffer'));

const fullness = computed(() => (props.data.percentage >= 90 ? 'text-danger' : props.data.percentage >= 75 ? 'text-warning' : 'text-fg'));

/** By the names the agent gives them */
const COLORS: Partial<Record<string, string>> = {
  'System prompt': 'bg-tag-9',
  'System tools': 'bg-tag-1',
  'MCP tools': 'bg-tag-6',
  'Custom Agents': 'bg-tag-4',
  'Memory files': 'bg-tag-2',
  'Skills': 'bg-tag-7',
  'Messages': 'bg-tag-3',
};
const colorOf = (name: string) => COLORS[name] ?? 'bg-tag-8';

const short = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const tokens = (count: number) => short.format(count);

/** The last names of a path, which tell it from the others */
const endOf = (path: string) => {
  const names = path.split('/').filter(Boolean);
  return names.length > 3 ? `…/${names.slice(-3).join('/')}` : path;
};
</script>
