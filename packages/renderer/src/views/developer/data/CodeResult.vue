<template>
  <div class="flex min-h-0 flex-col">
    <EmptyState v-if="!last" class="flex-1" title="No results yet" text="Run the code to see what it returns." />

    <EmptyState
      v-else-if="last.kind === 'stopped'"
      class="flex-1"
      title="Stopped"
      :text="STILL_GOING[last.isUnlimited ? 'whole' : 'short']"
    />

    <div v-else-if="last.kind === 'failed'" role="alert" class="min-h-0 flex-1 overflow-auto p-3 text-sm">
      <p class="mb-1 font-medium text-danger">{{ kind === 'query' ? 'Query failed' : 'Transaction failed' }}</p>
      <pre class="whitespace-pre-wrap break-words font-mono text-xs text-fg">{{ last.text }}</pre>
      <Button v-if="last.isTooLong" class="mt-3" @click="emit('run-unlimited')">Run without a time limit…</Button>
    </div>

    <template v-else>
      <div class="flex h-8 shrink-0 items-center gap-3 border-b border-line px-3 text-xs text-fg-muted">
        <Check v-if="kind === 'transaction'" :size="14" class="-mr-2 text-success" aria-hidden="true" />
        <span role="status">{{ words }}</span>
        <span class="tabular-nums" :class="slowness" title="How long the code took">{{ took }}</span>
        <span class="flex-1" />
        <Pager v-if="table && table.rows.length > PAGE" :from="from" :size="PAGE" :total="table.rows.length" @go="from = $event" />
      </div>

      <div v-if="table" class="flex min-h-0 flex-1">
        <DataTable
          class="min-w-0 flex-1"
          label="Results"
          :fields="table.fields"
          :rows="table.rows.slice(from, from + PAGE)"
          :selected="opened === undefined ? undefined : opened - from"
          :menu="(index) => menuOf(from + index)"
          @open="opened = opened === from + $event ? undefined : from + $event"
          @follow="emit('follow', $event)"
        />
        <section v-if="opened !== undefined" class="flex w-96 shrink-0 flex-col border-l border-line bg-base" aria-label="Selected result">
          <header class="flex h-8 shrink-0 items-center gap-1 border-b border-line pl-3 pr-1.5">
            <span class="min-w-0 flex-1 truncate font-mono text-xs">{{ idOf(opened) ?? `${formatCount(opened + 1)}.` }}</span>
            <Button v-if="idOf(opened)" variant="ghost" size="sm" @click="emit('follow', idOf(opened)!)">Open row</Button>
            <IconButton :icon="X" label="Close" size="sm" @click="opened = undefined" />
          </header>
          <div class="min-h-0 flex-1 overflow-auto p-3 text-sm"><DataRenderer :data="items[opened]" /></div>
        </section>
      </div>

      <div v-else-if="shape?.kind === 'explanation'" class="min-h-0 flex-1 overflow-auto p-3">
        <table class="w-full text-left text-sm">
          <thead>
            <tr class="text-xs text-fg-muted">
              <th scope="col" class="pb-1 font-medium">Step</th>
              <th scope="col" class="pb-1 font-medium">Index</th>
              <th scope="col" class="pb-1 text-right font-medium">Scanned</th>
              <th scope="col" class="pb-1 text-right font-medium">Kept</th>
              <th scope="col" class="pb-1 text-right font-medium">Time</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(stage, index) in shape.stages" :key="index" class="border-t border-line">
              <td class="py-1 font-mono text-xs">{{ stage.stage }}</td>
              <!-- Without an index it looked at every row there was -->
              <td class="py-1 font-mono text-xs" :class="stage.index?.startsWith('none') && 'text-warning'">{{ stage.index }}</td>
              <td class="py-1 text-right tabular-nums">{{ formatCount(stage.visited) }}</td>
              <td class="py-1 text-right tabular-nums">{{ formatCount(stage.kept) }}</td>
              <td class="py-1 text-right tabular-nums">{{ formatTook(stage.ms) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-else-if="shape" class="min-h-0 flex-1 overflow-auto p-3 text-sm">
        <DataRenderer v-if="shape.kind === 'object'" :data="shape.value" />
        <pre
          v-else-if="typeof last.answer.result === 'string' && last.answer.result"
          class="whitespace-pre-wrap break-words font-mono text-xs"
          >{{ last.answer.result }}</pre>
        <CellText v-else-if="shape.kind === 'value'" :cell="shape.cell" @follow="emit('follow', $event)" />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Braces, Check, Copy, Table2, Trash2, X } from 'lucide-vue-next';
import { shapeOf, type Cell, type CodeRequest } from '@apackdev/host/fe';
import DataRenderer from '@apackdev/ui/components/DataRenderer';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import { formatCount, formatSize } from '@apackdev/ui/format';
import { copyText } from '../copy-text.ts';
import { PAGE } from '../places.ts';
import CellText from './CellText.vue';
import type { CodeEnd } from './console.ts';
import DataTable from './DataTable.vue';
import Pager from './Pager.vue';

const props = defineProps<{
  kind: CodeRequest['kind'];
  last: CodeEnd | undefined;
  isType: (name: string) => boolean;
}>();

const emit = defineEmits<{
  /** A row was asked for, by its id */
  'follow': [id: string];
  'delete': [id: string];
  /** The query again, without the time it may take */
  'run-unlimited': [];
}>();

const STILL_GOING = {
  short: "The query may keep running for a few seconds. Its results won't be shown.",
  whole: 'The query keeps running until it is done, and everything else in apack waits for it. To end it now, quit apack.',
};

const answer = computed(() => (props.last?.kind === 'answered' ? props.last.answer : undefined));
const shape = computed(() => (answer.value?.result === undefined ? undefined : shapeOf(answer.value.result, props.isType)));
const items = computed(() => (Array.isArray(answer.value?.result) ? (answer.value.result as readonly unknown[]) : []));

/** A list as a table: of rows by their fields, and of anything else in one column */
const table = computed((): { fields: readonly string[]; rows: readonly { id?: string; cells: readonly (Cell | null)[] }[] } | undefined => {
  const held = shape.value;
  if (held?.kind === 'rows') return held;
  if (held?.kind === 'values' && held.cells.length > 0) return { fields: ['Value'], rows: held.cells.map((cell) => ({ cells: [cell] })) };
  return undefined;
});

const from = ref(0);
/** Which item is shown beside the table */
const opened = ref<number>();
watch(answer, () => {
  from.value = 0;
  opened.value = undefined;
});

const idOf = (index: number) => table.value?.rows[index]?.id;

function menuOf(index: number): MenuItem[] {
  const id = idOf(index);
  const copy = {
    label: 'Copy as JSON',
    icon: Braces,
    run: () => void copyText(JSON.stringify(items.value[index], null, 2), id ?? 'as JSON'),
  };
  if (!id) return [copy];
  return [
    { label: 'Open row', icon: Table2, run: () => emit('follow', id) },
    copy,
    { label: 'Copy ID', icon: Copy, run: () => void copyText(id, id) },
    { separator: true },
    { label: 'Delete…', icon: Trash2, danger: true, run: () => emit('delete', id) },
  ];
}

/** What came back, in words */
const words = computed(() => {
  const { count, size, result } = answer.value!;
  if (size !== undefined) {
    const what = `${formatSize(size)} of JSON${count === undefined ? '' : ` in ${formatCount(count, 'item')}`}`;
    return `The result is too large to show: ${what}. Return less of it, for example with limit(20) or pick(['label']).`;
  }
  const held = shape.value;
  if (!held)
    return props.kind === 'transaction' ? 'Done. The code returned nothing.' : 'The code returned nothing. Use return to see a result.';
  if (held.kind === 'explanation') return `${formatCount(held.found, 'row')} found, ${formatCount(held.visited)} scanned`;
  if (held.kind === 'object') return 'Returned an object';
  if (held.kind === 'value') return `Returned ${typeof result === 'object' ? 'null' : `a ${typeof result}`}`;
  if (items.value.length === 0) return 'Returned an empty list';
  const all = formatCount(count!, held.kind === 'rows' ? 'row' : 'value');
  return items.value.length < count! ? `The first ${formatCount(items.value.length)} of ${all}` : all;
});

const formatTook = (ms: number) => {
  if (ms < 1) return `${ms.toFixed(3)} ms`;
  return ms < 1000 ? `${ms.toFixed(1)} ms` : `${(ms / 1000).toFixed(2)} s`;
};
const took = computed(() => formatTook(answer.value!.ms));
const slowness = computed(() => {
  const { ms } = answer.value!;
  if (ms < 100) return 'text-success';
  return ms < 1000 ? 'text-warning' : 'text-danger';
});
</script>
