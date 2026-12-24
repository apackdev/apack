<template>
  <div class="flex h-full min-h-0 flex-col bg-surface text-fg">
    <header class="flex h-header shrink-0 items-center gap-3 border-b border-line px-3">
      <Segmented
        label="Page"
        hide-label
        size="sm"
        :model-value="mode === 'logs' ? 'logs' : 'data'"
        :options="PAGES"
        @update:model-value="open($event === 'logs' ? 'logs' : left.mode)"
      />
      <Segmented
        v-if="mode !== 'logs'"
        label="What is shown of the data"
        hide-label
        size="sm"
        :model-value="mode"
        :options="MODES"
        @update:model-value="open"
      />
    </header>
    <LogsPage v-if="mode === 'logs'" class="min-h-0 flex-1" />
    <DataPage v-else class="min-h-0 flex-1" />
  </div>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue';
import { HOST } from '@apackdev/host/fe';
import { usePlace, useSurfaceDraft } from '@apackdev/sdk/fe';
import Segmented from '@apackdev/ui/design/Segmented';
import DataPage from './data/DataPage.vue';
import LogsPage from './logs/LogsPage.vue';
import type { DeveloperPlaces, RowsPlace } from './places.ts';

type Mode = keyof DeveloperPlaces;

const PAGES: { value: 'data' | 'logs'; label: string }[] = [
  { value: 'data', label: 'Data' },
  { value: 'logs', label: 'Logs' },
];
const MODES: { value: Exclude<Mode, 'logs'>; label: string }[] = [
  { value: 'rows', label: 'Rows' },
  { value: 'query', label: 'Query' },
  { value: 'transaction', label: 'Transaction' },
];

const place = usePlace<DeveloperPlaces>();
const mode = computed((): Mode => (['query', 'transaction', 'logs'] as const).find((name) => place.at(name)) ?? 'rows');

/** Where the data page was left, to be back there from the logs, and at its rows from a console */
const left = useSurfaceDraft<{ mode: Exclude<Mode, 'logs'>; rows?: RowsPlace }>(HOST.developer, 'left', { mode: 'rows' });
watch(
  [mode, () => place.at('rows')],
  ([now, rows]) => {
    if (now !== 'logs') left.value.mode = now;
    if (rows) left.value.rows = rows;
  },
  { immediate: true },
);

function open(name: Mode) {
  if (name !== 'rows') place.go(name);
  else if (left.value.rows) place.go('rows', left.value.rows);
  else place.home();
}

place.breadcrumbs(() => {
  const rows = place.at('rows');
  if (!rows) return [{ label: [...MODES, ...PAGES].find(({ value }) => value === mode.value)?.label }];
  const { id, ...table } = rows;
  return [{ label: rows.type, to: { name: 'rows', params: table } }, { label: id }];
});
</script>
