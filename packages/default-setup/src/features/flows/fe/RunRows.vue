<template>
  <ul class="m-0 flex list-none flex-col gap-px p-0">
    <li v-for="run in runs" :key="run.id" class="flex items-center gap-1">
      <RowButton :id="rowId(run.id)" :current="run.id === shown" class="min-w-0 flex-1" @click="emit('open', run.id)">
        <template #icon><RunState :status="run.status" :error="run.error" /></template>
        <template v-if="!isOfOneFlow"> <span class="text-fg">{{ run.label }}</span>{{ ' ' }} </template>
        <span :class="!isOfOneFlow && 'text-xs text-fg-subtle'">{{
          run.within ? `In ${run.within.label}` : eventInWords(catalog, run.event ?? '')
        }}</span>
        <span v-if="run.error" class="block truncate text-xs text-danger">{{ run.error }}</span>
        <template #after>
          <span class="tabular-nums">{{ formatDuration((run.completedAt ?? Math.max(now, run.startedAt)) - run.startedAt) }}</span>
          <span class="text-right" :class="isOfOneFlow ? 'w-14' : 'w-24'">{{
            isOfOneFlow ? formatRelativeTime(run.startedAt, now) : formatDateTime(run.startedAt, now)
          }}</span>
        </template>
      </RowButton>
      <IconButton v-if="run.status === 'active'" :icon="Square" :label="`Stop ${run.label}`" size="sm" @click="stop({ run: run.id })" />
    </li>
  </ul>
</template>

<script setup lang="ts">
import { useId } from 'vue';
import { useNow } from '@apackdev/ui/composables/useNow';
import IconButton from '@apackdev/ui/design/IconButton';
import RowButton from '@apackdev/ui/design/RowButton';
import { formatDateTime, formatDuration, formatRelativeTime } from '@apackdev/ui/format';
import { Square } from 'lucide-vue-next';
import { useFeature } from '#generated/fe.ts';
import { eventInWords, type FlowCatalog } from '../model/catalog.ts';
import type { RunSummary } from '../run/history.ts';
import RunState from './RunState.vue';

/** Runs, the newest first: how each went, what it started on, when, and for how long. One that goes on can be stopped */
const props = defineProps<{
  runs: readonly RunSummary[];
  catalog: FlowCatalog;
  /** They are all of one flow, which is said already */
  isOfOneFlow?: boolean;
  /** The one that is open */
  shown?: string;
}>();
const emit = defineEmits<{ open: [id: string] }>();

const { stop } = useFeature('flows').run;
const now = useNow(() => (props.runs.some(({ status }) => status === 'active') ? 1_000 : 30_000));

const own = useId();
const rowId = (run: string) => `${own}-${run}`;
defineExpose({
  /** Puts the keys on a run, where it is one of these */
  focus: (run: string) => document.getElementById(rowId(run))?.focus(),
});
</script>
