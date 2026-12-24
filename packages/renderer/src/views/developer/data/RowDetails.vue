<template>
  <section class="flex h-full flex-col bg-base" :aria-label="`Row ${id}`">
    <header class="flex h-9 shrink-0 items-center gap-1 border-b border-line pl-3 pr-1.5">
      <h2 class="min-w-0 flex-1 truncate font-mono text-xs" :title="id">{{ id }}</h2>
      <template v-if="row">
        <IconButton :icon="Braces" label="Copy as JSON" size="sm" @click="emit('copy-json')" />
        <IconButton :icon="Copy" label="Copy ID" size="sm" @click="emit('copy-id')" />
        <IconButton :icon="Trash2" label="Delete row…" tone="danger" size="sm" @click="emit('delete')" />
      </template>
      <IconButton :icon="X" label="Close" size="sm" @click="emit('close')" />
    </header>

    <div v-if="row" class="min-h-0 flex-1 overflow-y-auto">
      <div v-if="row.isInTrash || row.roles.length > 0" class="flex flex-wrap gap-1 px-3 pt-3">
        <Badge v-if="row.isInTrash" tone="warning">In the trash</Badge>
        <Badge v-for="role in row.roles" :key="role" tone="accent">{{ role }}</Badge>
      </div>
      <dl class="space-y-3 p-3 text-sm">
        <div v-for="field in row.fields" :key="field.name">
          <dt class="mb-0.5 text-xs text-fg-subtle">{{ field.name }}</dt>
          <dd class="break-words">
            <CellText v-if="isPlain(field.value)" :cell="cellOf(field.value, field.name, isType)" @follow="emit('follow', $event)" />
            <pre v-else-if="typeof field.value === 'string'" class="whitespace-pre-wrap font-sans">{{ field.value }}</pre>
            <DataRenderer v-else :data="field.value" />
            <p v-if="field.size !== undefined" class="mt-1 text-xs text-fg-subtle">
              Only the beginning of {{ formatCount(field.size, 'character') }} is shown. To get all of it, copy the row as JSON.
            </p>
          </dd>
        </div>
      </dl>
      <div v-if="row.links.length > 0" class="space-y-3 border-t border-line p-3 text-sm">
        <div v-for="link in row.links" :key="`${link.kind} ${link.direction}`">
          <h3 class="mb-1 flex items-center gap-1 text-xs text-fg-subtle">
            <component :is="link.direction === 'out' ? ArrowRight : ArrowLeft" :size="12" aria-hidden="true" />
            <span class="sr-only">{{ link.direction === 'out' ? 'Outgoing links:' : 'Incoming links:' }}</span>
            <span class="font-mono">{{ link.kind }}</span>
            <span class="ml-auto tabular-nums">{{ formatCount(link.count) }}</span>
          </h3>
          <ul>
            <li v-for="(linked, index) in link.rows" :key="index">
              <RowButton @click="emit('follow', linked.id)">
                <template #icon><span class="shrink-0 text-xs text-fg-subtle">{{ linked.type }}</span></template>
                <span class="text-accent">{{ linked.title ?? linked.id }}</span>
                <template v-if="linked.isInTrash || linked.weight !== undefined" #after>
                  <Badge v-if="linked.isInTrash" tone="warning">In the trash</Badge>
                  <span v-if="linked.weight !== undefined" class="tabular-nums">{{ linked.weight }}</span>
                </template>
              </RowButton>
              <pre v-if="linked.info !== undefined" class="overflow-x-auto px-1.5 pb-1 text-xs text-fg-muted">{{
                JSON.stringify(linked.info)
              }}</pre>
            </li>
          </ul>
          <p v-if="link.count > link.rows.length" class="px-1.5 pt-1 text-xs text-fg-subtle">
            and {{ formatCount(link.count - link.rows.length) }} more
          </p>
        </div>
      </div>
    </div>
    <EmptyState v-else-if="row === null" title="Row not found" text="It was deleted, or its pack is turned off or removed." />
    <LoadState v-else class="min-h-0 flex-1" :of="view" what="the row" />
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ArrowLeft, ArrowRight, Braces, Copy, Trash2, X } from 'lucide-vue-next';
import { cellOf, type DataRow } from '@apackdev/host/fe';
import type { ViewState } from '@apackdev/sdk/fe';
import DataRenderer from '@apackdev/ui/components/DataRenderer';
import Badge from '@apackdev/ui/design/Badge';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import LoadState from '@apackdev/ui/design/LoadState';
import RowButton from '@apackdev/ui/design/RowButton';
import { formatCount } from '@apackdev/ui/format';
import CellText from './CellText.vue';

const { view } = defineProps<{
  id: string;
  /** Its view, which has `null` where there is no such row */
  view: ViewState<DataRow | null>;
  isType: (name: string) => boolean;
}>();

const emit = defineEmits<{
  /** Another row, by its id: one it is linked to, or one a field names */
  'follow': [id: string];
  'copy-json': [];
  'copy-id': [];
  'delete': [];
  'close': [];
}>();

const row = computed(() => view.data);

/** Whether a table's cell can say all of it. A text on one line can, unless a cell would cut it */
const isPlain = (value: unknown) =>
  value === null
  || typeof value === 'number'
  || typeof value === 'boolean'
  || (typeof value === 'string' && value.length <= 200 && !value.includes('\n'));
</script>
