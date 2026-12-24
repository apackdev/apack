<template>
  <section class="flex min-w-52 flex-1" :aria-label="status.label">
    <div
      class="flex min-w-0 flex-1 flex-col rounded-lg border transition-colors duration-fast"
      :class="isOver ? 'border-accent bg-accent/5' : 'border-line bg-sunken'"
      role="presentation"
      @dragover="dragOver"
      @dragleave="dragLeave"
      @drop="putDown"
    >
      <h2 class="flex shrink-0 items-center gap-2 px-3 pb-1 pt-2.5 text-sm font-medium text-fg">
        <component :is="dotOf(status.color)" />
        <span class="truncate">{{ status.label }}</span>
        <span class="text-xs tabular-nums text-fg-subtle">{{ total }}</span>
      </h2>
      <ThreadList
        ref="list"
        class="flex-1 p-1.5"
        :label="status.label"
        :items="threads"
        :selection="selection"
        :query="filter.text"
        :has-more="hasMore"
        movable
        is-tall
        @chat="(threadId) => emit('chat', threadId)"
        @update:selection="(ids) => emit('update:selection', ids)"
        @drag="(_event, given) => emit('update:dragged', given)"
        @more="more"
      >
        <template v-if="total === undefined" #empty><LoadState :of="view" what="the threads" /></template>
      </ThreadList>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue';
import LoadState from '@apackdev/ui/design/LoadState';
import type { ThreadFilter, ThreadRow } from '#features/threads/be/thread-list.ts';
import type { ThreadStatusOption } from '../../../be/types.ts';
import { dotOf } from '../../components/dot-of.ts';
import ThreadList from '../../components/ThreadList.vue';
import { useThreads } from '../../composables/useThreads.ts';
import { setStatus } from '../../thread-actions.ts';

/** The threads that have one status. A thread that is dropped here gets it */
const props = defineProps<{
  status: ThreadStatusOption;
  /** Those that stand here */
  filter: ThreadFilter;
  selection: readonly string[];
  /** What is being dragged over the board */
  dragged: readonly ThreadRow[];
}>();
const emit = defineEmits<{ 'chat': [threadId: string]; 'update:selection': [ids: string[]]; 'update:dragged': [threads: ThreadRow[]] }>();

const { view, threads, total, hasMore, more } = useThreads(() => ({ filter: props.filter, order: 'created', pinnedFirst: true }), 20);

const isOver = ref(false);

function dragOver(event: DragEvent) {
  if (props.dragged.every(({ status }) => status === props.status.label)) return;
  event.preventDefault();
  // The list under the pointer refuses a thread of its own, whose status may be one that is gone
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  isOver.value = true;
}

function dragLeave(event: DragEvent) {
  if (!(event.currentTarget as Element).contains(event.relatedTarget as Node | null)) isOver.value = false;
}

function putDown(event: DragEvent) {
  if (!isOver.value) return;
  event.preventDefault();
  isOver.value = false;
  void setStatus(props.dragged, props.status.label);
  emit('update:dragged', []);
}

const list = useTemplateRef('list');
defineExpose({
  label: computed(() => props.status.label),
  threadOf: (threadId: string) => threads.value.find(({ id }) => id === threadId),
  /** What has the focus while the keys are on one of its threads */
  element: () => list.value?.element(),
  reveal: (threadId: string) => list.value?.reveal(threadId),
});
</script>
