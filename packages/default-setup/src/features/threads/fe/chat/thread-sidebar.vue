<template>
  <section aria-label="Threads" class="flex h-full min-w-0 shrink-0 flex-col overflow-hidden border-r border-line bg-surface">
    <header class="flex h-header shrink-0 items-center gap-1 pl-3 pr-2">
      <h2 class="min-w-0 flex-1 truncate text-sm font-medium text-fg">{{ isArchive ? 'Archived threads' : 'Threads' }}</h2>
      <IconButton :icon="Archive" label="Archived threads" :pressed="isArchive" size="sm" @click="isArchive = !isArchive" />
      <IconButton :icon="X" label="Hide the sidebar" :shortcut="shortcuts['threads-list']" size="sm" @click="emit('close')" />
    </header>
    <ThreadSearch class="flex-1" @open="(event) => emit('open', event)">
      <ThreadList
        v-model:expanded="expanded"
        class="flex-1 px-1.5 pb-1.5"
        :label="isArchive ? 'Archived threads' : 'Threads'"
        :items="items"
        :view="view"
        :has-more="hasMore"
        :menu="isArchive ? undefined : groupEntries"
        @chat="(threadId) => emit('open', { type: 'OPEN_THREAD_CHAT', threadId })"
        @more="more"
      >
        <template #empty>
          <EmptyState
            v-if="total === 0"
            :title="isArchive ? 'No archived threads' : 'No threads yet'"
            :icon="isArchive ? Archive : MessageCircle"
          />
          <!-- What was listed before is still there, and is none of these -->
          <LoadState v-else what="the threads" />
        </template>
      </ThreadList>
    </ThreadSearch>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { Archive, FolderMinus, FolderPlus, MessageCircle, Plus, X } from 'lucide-vue-next';
import { ask, useSurfaceDraft } from '@apackdev/sdk/fe';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import LoadState from '@apackdev/ui/design/LoadState';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import type { ThreadHit } from '#features/threads/be/find.ts';
import type { ThreadRow } from '#features/threads/be/thread-list.ts';
import { ref as featureRef } from '#generated/ref.ts';
import { useFeature, useState } from '#generated/fe.ts';
import ThreadList, { type ThreadItem } from '../components/ThreadList.vue';
import ThreadSearch from '../components/ThreadSearch.vue';
import { useThreads } from '../composables/useThreads.ts';
import { groupDot, sidebarItems } from './sidebar-items.ts';

/** Every thread, beside the chat */
const emit = defineEmits<{ /** What was pressed is to be opened in the chat */ open: [event: ThreadHit['open']]; close: [] }>();

const { shortcuts } = useFeature('threads');
const { child } = useState('threads');
const { state: tabBar, send: sendTabs } = useState(() => child('tabBar'));

const isArchive = ref(false);
const { view, threads, total, hasMore, more } = useThreads(
  () => ({ filter: { archived: isArchive.value }, order: 'used', pinnedFirst: !isArchive.value }),
  100,
);

const items = computed((): readonly ThreadItem[] => {
  // What was listed before stays until the other list is read
  const listed = threads.value.filter(({ archived }) => (archived === true) === isArchive.value);
  return isArchive.value || !tabBar.value ? listed : sidebarItems(listed, tabBar.value.data, Date.now());
});

/** The headings that are open. All are shut at first, which shows what there is */
const expanded = useSurfaceDraft<string[]>(featureRef('threads'), 'sidebar-open', []);

/** What the menu of a thread does with the groups of the tabs. A thread that is no tab yet becomes one */
function groupEntries([{ id }]: readonly ThreadRow[]): MenuItem[] {
  if (!tabBar.value) return [];
  const { tabs, groups } = tabBar.value.data;
  const group = tabs.find((tab) => tab.id === id)?.group;
  const move = (to: string | undefined, isPinned: boolean) =>
    sendTabs({ type: 'MOVE_TABS', move: { id, isGroup: false, before: undefined, group: to, isPinned } });
  return [
    {
      label: 'Add to group',
      icon: FolderPlus,
      items: [
        { label: 'New group…', icon: Plus, run: () => void startGroup(id) },
        ...(groups.length > 0 ? [{ separator: true } as const] : []),
        ...groups.map((one) => ({
          label: one.name,
          icon: groupDot(one),
          checked: one.id === group,
          run: () => move(one.id, one.isPinned === true),
        })),
      ],
    },
    ...(group === undefined
      ? []
      : [
          {
            label: 'Remove from group',
            icon: FolderMinus,
            run: () => move(undefined, groups.find((one) => one.id === group)?.isPinned === true),
          },
        ]),
  ];
}

async function startGroup(threadId: string) {
  const name = await ask({ title: 'New group', label: 'Name', placeholder: 'What these threads have in common', action: 'Create' });
  if (name) sendTabs({ type: 'GROUP_TAB', threadId, name });
}
</script>
