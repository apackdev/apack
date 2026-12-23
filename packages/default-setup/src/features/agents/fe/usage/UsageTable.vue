<template>
  <table class="w-full table-fixed text-sm">
    <caption class="sr-only">{{ caption }}</caption>
    <thead class="text-xs text-fg-subtle">
      <tr class="border-b border-line">
        <th scope="col" class="py-1.5 text-left font-normal">{{ of }}</th>
        <th scope="col" class="w-14 py-1.5 text-right font-normal">Turns</th>
        <th scope="col" class="w-16 py-1.5 text-right font-normal">Read</th>
        <th scope="col" class="hidden w-16 py-1.5 text-right font-normal @md:table-cell">Written</th>
        <th scope="col" class="w-28 py-1.5 text-right font-normal">Cost</th>
      </tr>
    </thead>
    <tbody class="tabular-nums">
      <tr v-for="row in rows" :key="row.key" class="border-b border-line align-baseline last:border-b-0">
        <th scope="row" class="truncate py-1.5 pr-3 text-left font-normal"><slot :row="row">{{ row.name }}</slot></th>
        <td class="py-1.5 text-right">{{ formatCount(row.sum.turns) }}</td>
        <td class="py-1.5 text-right">{{ formatTokens(row.sum.read) }}</td>
        <td class="hidden py-1.5 text-right @md:table-cell">{{ formatTokens(row.sum.written) }}</td>
        <td class="py-1.5 text-right">
          <span v-if="row.sum.costed === 0" class="text-fg-subtle">Not reported</span>
          <template v-else>
            {{ formatCost(row.sum.cost) }}
            <span v-if="partOf(row.sum)" class="block text-2xs text-fg-subtle">{{ partOf(row.sum) }}</span>
          </template>
        </td>
      </tr>
    </tbody>
  </table>
</template>

<script lang="ts">
import type { UsageSum } from '#features/agents/be/usage.ts';

export interface UsageRow {
  readonly key: string;
  readonly name: string;
  readonly sum: UsageSum;
}
</script>

<script setup lang="ts" generic="Row extends UsageRow">
// What some turns took together, a row for each of what they are told apart by
import { formatCount } from '@apackdev/ui/format';
import { formatCost, formatTokens, partOf } from '../../words.ts';

defineProps<{
  caption: string;
  /** What each row is: `Agent` */
  of: string;
  rows: readonly Row[];
}>();

defineSlots<{ /** What stands for a row's name */ default?(scope: { row: Row }): unknown }>();
</script>
