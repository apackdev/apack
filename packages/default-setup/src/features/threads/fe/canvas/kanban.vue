<template>
  <div class="flex h-full min-h-0 flex-col">
    <ThreadsHeader />
    <EmptyState
      v-if="settings && statuses.length === 0"
      title="No statuses"
      text="The board has a column for each status a thread can have."
      :icon="Columns3"
    >
      <Button @click="openSettings({ kind: 'feature', featureRef: ref('threads') })">Add statuses in Settings</Button>
    </EmptyState>
    <div
      v-else
      class="flex min-h-0 flex-1 gap-3 overflow-x-auto p-3"
      role="presentation"
      @keydown="(event) => selection.length > 0 && onMoveKey(event, selection[0])"
      @dragend="dragged = []"
    >
      <BoardColumn
        v-for="(status, index) in statuses"
        :key="status.label"
        ref="columns"
        v-model:selection="selection"
        v-model:dragged="dragged"
        :status="status"
        :filter="filterOf(status.label, index === 0)"
        @chat="(threadId) => send({ type: 'OPEN_THREAD_CHAT', threadId })"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, shallowRef, useTemplateRef } from 'vue';
import { Columns3 } from 'lucide-vue-next';
import { openSettings } from '@apackdev/sdk/fe';
import { useMoveKeys } from '@apackdev/ui/composables/useMoveKeys';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import type { ThreadFilter, ThreadRow } from '#features/threads/be/thread-list.ts';
import { ref } from '#generated/ref.ts';
import { useSettings } from '#generated/settings-fe.ts';
import { useState } from '#generated/state-fe.ts';
import { useListFilter } from '../composables/useListFilter.ts';
import { threadFilter } from '../state/catalog.ts';
import { nameOf, setStatus } from '../thread-actions.ts';
import BoardColumn from './components/BoardColumn.vue';
import ThreadsHeader from './components/ThreadsHeader.vue';

/** A column for each status. A thread goes to another by being dragged there, or with Alt and an arrow */
const { send } = useState('threads');
const { value: settings } = useSettings('threads');
const { filter } = useListFilter();

const statuses = computed(() => settings.value?.statuses ?? []);
const selection = shallowRef<readonly string[]>([]);
const dragged = shallowRef<readonly ThreadRow[]>([]);

/** The threads of a column. The first has those too whose status is one there is no column for any more */
function filterOf(status: string, isFirst: boolean): ThreadFilter {
  const { statuses: chosen, ...others } = threadFilter({ ...filter.value, isRoot: false });
  if (chosen && !chosen.includes(status)) return { ids: [] };
  if (!isFirst || chosen) return { ...others, statuses: [status] };
  return { ...others, exceptStatuses: statuses.value.slice(1).map(({ label }) => label) };
}

const columns = useTemplateRef<InstanceType<typeof BoardColumn>[]>('columns');
const columnOf = (threadId: string) => columns.value?.find((column) => column.threadOf(threadId));

function step(threadId: string, by: 1 | -1): boolean {
  const column = columnOf(threadId);
  const thread = column?.threadOf(threadId);
  const to = statuses.value[statuses.value.findIndex(({ label }) => label === column?.label) + by];
  if (!thread || !to) return false;
  void setStatus([thread], to.label).then(() => columnOf(threadId)?.reveal(threadId));
  return true;
}

const { onMoveKey } = useMoveKeys<string>({
  moves: { ArrowLeft: (id) => step(id, -1), ArrowRight: (id) => step(id, 1) },
  placeOf: (id) => columnOf(id)?.label,
  nameOf(id) {
    const thread = columnOf(id)?.threadOf(id);
    return thread ? nameOf(thread) : '';
  },
  controlOf: (id) => columnOf(id)?.element(),
});
</script>
