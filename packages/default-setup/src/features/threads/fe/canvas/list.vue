<template>
  <div class="flex h-full min-h-0 flex-col">
    <ThreadsHeader />
    <ThreadList
      ref="list"
      class="flex-1 p-2"
      :label="filter.archived ? 'Archived threads' : 'Threads'"
      :items="threads"
      :view="view"
      :opens="settings?.clickToChat === false ? 'details' : 'chat'"
      :selection="selection"
      multiple
      :nests="!filter.archived"
      :query="filter.text"
      :has-more="hasMore"
      @chat="(threadId) => send({ type: 'OPEN_THREAD_CHAT', threadId })"
      @update:selection="select"
      @more="more"
    >
      <template #empty>
        <EmptyState
          v-if="others.data?.total"
          title="No matching threads"
          text="Every thread is left out by what was searched for or chosen."
          :icon="SearchX"
        >
          <Button @click="clear">{{ isChosen(filter) ? 'Clear filters' : 'Show threads under others too' }}</Button>
        </EmptyState>
        <EmptyState
          v-else-if="others.data && filter.archived"
          title="No archived threads"
          text="Threads you archive are kept here."
          :icon="Archive"
        />
        <EmptyState
          v-else-if="others.data"
          title="No threads yet"
          text="Create your first thread to start a conversation."
          :icon="MessageCircle"
        >
          <Button variant="solid" tone="accent" :icon="Plus" @click="send({ type: 'SHOW_CREATE_FORM' })">New thread</Button>
        </EmptyState>
        <LoadState v-else :of="others" what="the threads" />
      </template>
    </ThreadList>
  </div>
</template>

<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue';
import { Archive, MessageCircle, Plus, SearchX } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import LoadState from '@apackdev/ui/design/LoadState';
import { useFeature, useSettings, useState } from '#generated/fe.ts';
import ThreadList from '../components/ThreadList.vue';
import { useListFilter } from '../composables/useListFilter.ts';
import { useThreads } from '../composables/useThreads.ts';
import { isChosen, threadFilter } from '../state/catalog.ts';
import ThreadsHeader from './components/ThreadsHeader.vue';

const { send } = useState('threads');
const { value: settings } = useSettings('threads');
const { filter, selection, select, clear } = useListFilter();

const asked = computed(() => threadFilter(filter.value));
const { view, threads, total, hasMore, more } = useThreads(() => ({ filter: asked.value, order: 'created', pinnedFirst: true }), 20);

/** With none to show: whether there are any that are left out */
const others = useFeature('threads').view.threads(() =>
  total.value === 0 ? { filter: { archived: filter.value.archived }, limit: 0 } : null,
);

const list = useTemplateRef('list');
watch(
  () => JSON.stringify(asked.value),
  () => list.value?.toTop(),
);
</script>
