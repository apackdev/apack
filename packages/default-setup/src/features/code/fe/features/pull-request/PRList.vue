<template>
  <div class="shrink-0 space-y-1.5 p-1.5">
    <SearchBox
      v-model="typed"
      label="Search pull requests or enter a number"
      placeholder="Search or enter a number"
      size="sm"
      :loading="list?.pending.first"
      @keydown.enter="flush"
      @keydown.down.prevent="tree?.focus()"
    />
    <Segmented
      label="Which to list"
      hide-label
      size="sm"
      :model-value="list?.data.state"
      :options="STATES"
      @update:model-value="send({ type: 'SHOW_STATE', state: $event })"
    />
  </div>
  <div v-if="list" class="min-h-0 overflow-y-auto px-1.5 pb-1.5">
    <LoadState v-if="!list.data.isRead && list.pending.first" what="the pull requests" />
    <div v-else-if="list.data.isRead">
      <Tree ref="tree" label="Pull requests" :nodes="rows" @open="emit('pick', $event.data.number)">
        <template #after="{ node }"><PRState v-if="!isPlainlyOpen(node.data)" :pr="node.data" /></template>
        <template #empty>
          <p class="px-1.5 py-1 text-xs text-fg-muted">{{ list.data.query ? `Nothing matches “${list.data.query}”` : none }}</p>
        </template>
      </Tree>
    </div>
    <!-- While the first page is read again there is no telling where the next one begins -->
    <Button
      v-if="list.data.next !== null && !list.pending.first"
      variant="ghost"
      size="sm"
      class="mt-1 w-full"
      :loading="list.pending.more"
      @click="send({ type: 'READ_MORE' })"
      >Show more</Button
    >
  </div>
</template>

<script lang="ts">
/** One that is open and no draft, as most of a list are: nothing is said of how it stands */
export const isPlainlyOpen = ({ state, isDraft }: Read<Pick<GhPullRequest, 'state' | 'isDraft'>>): boolean => state === 'OPEN' && !isDraft;
</script>

<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue';
import type { Read } from '@apackdev/state';
import { useDebounce } from '@apackdev/ui/composables/useDebounce';
import Button from '@apackdev/ui/design/Button';
import LoadState from '@apackdev/ui/design/LoadState';
import SearchBox from '@apackdev/ui/design/SearchBox';
import Segmented from '@apackdev/ui/design/Segmented';
import Tree, { type TreeNode } from '@apackdev/ui/design/Tree';
import type { PRListState } from '#features/pullRequests/be/github-api.ts';
import type { GhPullRequest } from '#features/pullRequests/be/types.ts';
import { useState } from '#generated/fe.ts';
import PRState from './PRState.vue';
import { usePullRequest } from './usePullRequest.ts';

/** The pull requests GitHub has, by how they stand and what is looked for, a page at a time. What is picked is done by whoever shows this */
const emit = defineEmits<{ pick: [number: number] }>();

const { pr, part } = usePullRequest();
const { state: list, send } = useState(() => part('list'));
const tree = useTemplateRef('tree');
send({ type: 'READ' });

const STATES: { value: PRListState; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'closed', label: 'Closed' },
  { value: 'merged', label: 'Merged' },
  { value: 'all', label: 'All' },
];
const none = computed(() => (list.value?.data.state === 'all' ? 'No pull requests' : `No ${list.value?.data.state} pull requests`));

const rows = computed(() =>
  (list.value?.data.prs ?? []).map((one): TreeNode<Read<GhPullRequest>> => ({
    id: String(one.number),
    name: `#${one.number} ${one.title}`,
    isCurrent: one.number === pr.value?.number,
    data: one,
  })),
);

/** What is typed, by which GitHub searches once typing pauses: each key is not a search of its own */
const typed = ref(list.value?.data.query ?? '');
const { debounced: search, flush } = useDebounce((query: string) => send({ type: 'SEARCH', query }), 300);
watch(typed, search);
</script>
