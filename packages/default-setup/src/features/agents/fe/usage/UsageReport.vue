<template>
  <EmptyState
    v-if="usage.total.turns === 0"
    :title="`No agent has worked in the last ${usage.days.length} days`"
    text="What their turns take is counted here."
  />
  <div v-else class="space-y-6 @container">
    <p class="text-xs text-fg-muted">The last {{ usage.days.length }} days. What was deleted or taken back isn't counted.</p>

    <dl class="grid grid-cols-2 gap-x-4 gap-y-4 @lg:grid-cols-4">
      <div v-for="fact in facts" :key="fact.name">
        <dt class="text-xs text-fg-muted">{{ fact.name }}</dt>
        <dd class="text-xl font-semibold">{{ fact.value }}</dd>
        <dd v-if="fact.about" class="text-xs text-fg-subtle">{{ fact.about }}</dd>
      </div>
    </dl>

    <section :aria-labelledby="`${id}-days`">
      <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 :id="`${id}-days`" class="text-sm font-medium">By day</h4>
        <Segmented v-model="shown" label="What the columns show" hide-label size="sm" :options="measures" />
      </div>
      <UsageChart :days="columns" :format="MEASURES[shown].format" :is-whole="shown !== 'cost'" />
      <Disclosure label="As a table" class="-mx-3 mt-2">
        <div class="px-3"><UsageTable caption="What the agents took each day" of="Day" :rows="days" /></div>
      </Disclosure>
    </section>

    <section :aria-labelledby="`${id}-agents`">
      <h4 :id="`${id}-agents`" class="mb-1 text-sm font-medium">By agent</h4>
      <UsageTable caption="What each agent took" of="Agent" :rows="agents" />
    </section>

    <section :aria-labelledby="`${id}-threads`">
      <h4 :id="`${id}-threads`" class="mb-1 text-sm font-medium">By thread</h4>
      <UsageTable v-slot="{ row }" caption="What each thread took" of="Thread" :rows="threads">
        <Button variant="link" :aria-label="`Open ${row.name}`" @click="emit('openThread', row.sum.thread)">{{ row.name }}</Button>
      </UsageTable>
      <Button v-if="threads.length < usage.threads.length" variant="ghost" size="sm" class="-ml-2 mt-1" @click="showsAll = true">
        Show all {{ formatCount(usage.threads.length) }}
      </Button>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import Button from '@apackdev/ui/design/Button';
import Disclosure from '@apackdev/ui/design/Disclosure';
import EmptyState from '@apackdev/ui/design/EmptyState';
import Segmented from '@apackdev/ui/design/Segmented';
import { formatCount, formatDate } from '@apackdev/ui/format';
import type { EARS } from '#generated/ears.ts';
import type { UsageSum } from '#features/agents/be/usage.ts';
import type { UsageReport } from '#features/agents/be/views.ts';
import UsageChart from './UsageChart.vue';
import UsageTable, { type UsageRow } from './UsageTable.vue';
import { formatCost, formatTokens, partOf } from '../../words.ts';

/** How many threads are listed until all are asked for */
const FIRST = 10;

/** What the agents took over the last days. A cost is only ever what an agent said it was, and it says where none did */
const props = defineProps<{
  usage: UsageReport;
  /** What an agent is called, by its id */
  nameOf: (agent: string) => string;
}>();
const emit = defineEmits<{ openThread: [thread: EARS.EntityId] }>();

interface Measure {
  label: string;
  /** How high a day's column is */
  of(sum: UsageSum): number;
  format(value: number): string;
  /** What is said of a day beside its column */
  says(sum: UsageSum): string;
}

const costOf = (sum: UsageSum) => [formatCost(sum.cost), partOf(sum)].filter(Boolean).join(' ');
const MEASURES = {
  tokens: {
    label: 'Tokens',
    of: (sum) => sum.read + sum.written,
    format: formatTokens,
    says: (sum) => `${formatTokens(sum.read)} read, ${formatTokens(sum.written)} written`,
  },
  cost: {
    label: 'Cost',
    of: (sum) => sum.cost,
    format: formatCost,
    says: (sum) => (sum.costed === 0 && sum.turns > 0 ? 'not reported' : costOf(sum)),
  },
  turns: { label: 'Turns', of: (sum) => sum.turns, format: (count) => formatCount(count), says: (sum) => formatCount(sum.turns, 'turn') },
} satisfies Record<string, Measure>;

const id = useId();
const shown = ref<keyof typeof MEASURES>('tokens');
const measures = computed(() =>
  (['tokens', 'cost', 'turns'] as const)
    // With no cost reported there is none to draw, which is not to say that it was nothing
    .filter((measure) => measure !== 'cost' || props.usage.total.costed > 0)
    .map((value) => ({ value, label: MEASURES[value].label })),
);
const showsAll = ref(false);

const facts = computed(() => {
  const { total, threads: had } = props.usage;
  const reported = partOf(total);
  return [
    { name: 'Turns', value: formatCount(total.turns), about: `in ${formatCount(had.length, 'thread')}` },
    { name: 'Tokens read', value: formatTokens(total.read), about: `${formatTokens(total.cached)} from the cache` },
    { name: 'Tokens written', value: formatTokens(total.written) },
    total.costed > 0
      ? { name: 'Cost', value: formatCost(total.cost), about: reported ? `as reported, ${reported}` : 'as the agents reported it' }
      : { name: 'Cost', value: '–', about: 'not reported by any agent' },
  ];
});

const columns = computed(() =>
  props.usage.days.map((sum) => ({ day: sum.day, value: MEASURES[shown.value].of(sum), says: MEASURES[shown.value].says(sum) })),
);
const days = computed((): UsageRow[] =>
  props.usage.days
    .filter(({ turns }) => turns > 0)
    .toReversed()
    .map((sum) => ({ key: String(sum.day), name: formatDate(sum.day), sum })),
);
const agents = computed((): UsageRow[] => props.usage.agents.map((sum) => ({ key: sum.agent, name: props.nameOf(sum.agent), sum })));
const threads = computed(() =>
  props.usage.threads
    .slice(0, showsAll.value ? undefined : FIRST)
    .map((sum) => ({ key: sum.thread, name: `${sum.shortCode} ${sum.topic}`.trim(), sum })),
);
</script>
