<template>
  <p v-if="said.length > 0" class="text-xs tabular-nums text-fg-subtle">{{ said.join(' · ') }}</p>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { formatDuration } from '@apackdev/ui/format';
import type { TurnUsage } from '#features/agents/be/types.ts';
import { formatCost, formatUsage } from '#features/agents/words.ts';

/** What a turn took, in a quiet line under its reply. What the agent didn't say is left out, a cost above all */
const { usage, cost, startedAt, endedAt } = defineProps<{
  usage?: TurnUsage;
  /** What the agent said it cost, in US dollars */
  cost?: number;
  startedAt?: number;
  endedAt?: number;
}>();

const said = computed(() => [
  ...(usage ? formatUsage(usage) : []),
  ...(startedAt !== undefined && endedAt !== undefined ? [formatDuration(endedAt - startedAt)] : []),
  ...(cost !== undefined ? [formatCost(cost)] : []),
]);
</script>
