<template>
  <!-- A click anywhere on the bar opens the list or shuts it, unless it is on what does something else -->
  <div
    ref="bar"
    role="presentation"
    class="@container mx-auto flex w-full max-w-[80%] cursor-pointer items-center gap-2 pb-2"
    @pointerdown.capture="wasOpen = isOpen"
    @click="isOpen = $event.detail === 0 ? !isOpen : !wasOpen"
  >
    <Button variant="ghost" size="sm" :icon="isOpen ? ChevronUp : History" :aria-expanded="isOpen" aria-haspopup="dialog">
      <span>Recent<span class="hidden @lg:inline">&nbsp;threads</span></span>
    </Button>
    <Popover
      v-model:open="isOpen"
      label="Recent threads"
      side="top"
      :anchor="bar ?? undefined"
      content-class="w-[var(--reka-popover-trigger-width)]"
    >
      <template #default="{ close }">
        <ThreadList
          class="max-h-80 p-1"
          label="Recent threads"
          :items="recent"
          @chat="(threadId) => close(() => emit('open-thread-chat', threadId))"
        >
          <template #empty>
            <EmptyState v-if="list.data" title="No threads yet" text="The ones you used last will be here." :icon="History" />
          </template>
        </ThreadList>
      </template>
    </Popover>

    <div class="flex min-w-0 flex-1 items-center justify-center gap-1">
      <template v-if="current">
        <!-- It takes no focus, which stays in the text being written -->
        <IconButton
          :icon="PanelLeft"
          label="Threads beside the chat"
          shortcut="cmd+e"
          size="sm"
          :pressed="hasSidebar"
          @mousedown.prevent
          @click.stop="emit('toggle-thread-sidebar')"
          @contextmenu.prevent.stop="emit('toggle-inline-dashboard')"
        />
        <RenameField
          v-if="isRenaming"
          :name="current.topic"
          label="Thread name"
          class="max-w-80 flex-1"
          @rename="(topic) => current && rename(current, topic)"
          @end="endRename"
        />
        <ContextMenu v-else :items="titleEntries" :label="nameOf(current)">
          <span class="flex min-w-0">
            <Button
              ref="title"
              variant="ghost"
              size="sm"
              class="min-w-0"
              aria-keyshortcuts="F2"
              :aria-label="`${nameOf(current)}: show its artifacts`"
              @click.stop="press"
              @keydown.f2.prevent="isRenaming = true"
            >
              <span class="truncate">{{ nameOf(current) }}</span>
            </Button>
          </span>
        </ContextMenu>
      </template>
    </div>

    <ContextMenu :items="placesForNew" label="Where the new thread belongs">
      <span class="flex shrink-0 items-center">
        <Button variant="ghost" size="sm" :icon="Plus" @click.stop="emit('new-thread')">
          <span>New<span class="hidden @lg:inline">&nbsp;thread</span></span>
        </Button>
        <Menu :items="placesForNew" side="top" align="end">
          <IconButton :icon="ChevronDown" label="In a project, or under another thread" size="sm" @click.stop />
        </Menu>
      </span>
    </ContextMenu>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, useTemplateRef } from 'vue';
import { ChevronDown, ChevronUp, FolderOpen, GitBranchPlus, History, PanelLeft, PanelTop, Plus, Shapes } from 'lucide-vue-next';
import { openSettings } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import ContextMenu from '@apackdev/ui/design/ContextMenu';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';
import Popover from '@apackdev/ui/design/Popover';
import RenameField from '@apackdev/ui/design/RenameField';
import { useView } from '#generated/fe.ts';
import { useAppSettings, useSettings } from '#generated/settings-fe.ts';
import { useState } from '#generated/state-fe.ts';
import { dotOf } from '../components/dot-of.ts';
import ThreadList from '../components/ThreadList.vue';
import { nameOf, rename } from '../thread-actions.ts';
import { threadMenu } from '../thread-menu.ts';

/** The bar under the chat: the threads used last, the one that is open, and a new one */
const props = defineProps<{
  /** What stands beside the chat and over it now */
  hasSidebar: boolean;
  hasArtifacts: boolean;
  hasTabs: boolean;
}>();
const emit = defineEmits<{
  'open-thread-chat': [threadId: string];
  'view-dashboard': [];
  'toggle-inline-dashboard': [];
  'toggle-thread-sidebar': [];
  'toggle-inline-tabs': [];
  'new-thread': [];
  'new-thread-as-child': [parentThreadId: string];
  'new-thread-in-project': [directory: string];
  'new-thread-no-project': [];
}>();

const { value: settings } = useSettings('threads');
const { value: app } = useAppSettings();

const list = useView(
  'threads',
  'threads',
  () =>
    settings.value && {
      filter: { archived: false },
      order: settings.value.recentThreadsSortOrder,
      limit: settings.value.recentThreadsLimit,
    },
  { keepPrevious: true },
);
const recent = computed(() => list.data?.threads ?? []);

const { child } = useState('threads');
const { state: activeChat } = useState(() => child('activeChat'));
const openId = computed(() => activeChat.value?.data.currentThread.id);
const open = useView('threads', 'threads', () => (openId.value ? { filter: { ids: [openId.value] } } : null));
const current = computed(() => open.data?.threads[0]);

const bar = useTemplateRef('bar');
const isOpen = ref(false);
/** Whether the list was open when the pointer went down on the bar, which shuts it as a press beside it does */
const wasOpen = ref(false);

const title = useTemplateRef<{ $el: HTMLElement }>('title');
const isRenaming = ref(false);
async function endRename(byKey: boolean) {
  isRenaming.value = false;
  await nextTick();
  if (byKey) title.value?.$el.focus();
}

/** Shows what was made in the thread that is open, or its tabs over the chat */
function press({ metaKey, ctrlKey }: MouseEvent) {
  if (metaKey || ctrlKey) emit('toggle-inline-tabs');
  else emit('view-dashboard');
}

const titleEntries = (): MenuItem[] =>
  current.value
    ? threadMenu([current.value], settings.value, {
        rename: () => (isRenaming.value = true),
        own: [
          { label: 'Artifacts beside the chat', icon: Shapes, checked: props.hasArtifacts, run: () => emit('toggle-inline-dashboard') },
          { label: 'Tabs over the chat', icon: PanelTop, checked: props.hasTabs, run: () => emit('toggle-inline-tabs') },
        ],
      })
    : [];

function placesForNew(): MenuItem[] {
  const projects = app.value?.projects ?? [];
  return [
    {
      label: 'In project',
      icon: FolderOpen,
      items: [
        { label: 'No project (ask me)', run: () => emit('new-thread-no-project') },
        ...projects.flatMap(({ name, color, directories }): MenuItem[] => [
          { separator: true },
          { heading: name },
          ...directories.map((directory) => ({
            label: directory.split('/').findLast(Boolean) ?? directory,
            icon: dotOf(color),
            run: () => emit('new-thread-in-project', directory),
          })),
        ]),
        ...(projects.length === 0 ? [{ separator: true } as const, { label: 'Set up projects', run: () => openSettings('projects') }] : []),
      ],
    },
    {
      label: 'As child of',
      icon: GitBranchPlus,
      items:
        recent.value.length > 0
          ? recent.value.map((thread) => ({
              label: `${thread.shortCode} ${nameOf(thread)}`,
              run: () => emit('new-thread-as-child', thread.id),
            }))
          : [{ heading: 'No threads yet' }],
    },
  ];
}

/** Whether something is being written elsewhere than to an agent, whose keys are its own */
const isWritingElsewhere = () => {
  const at = document.activeElement;
  return at !== null && !at.closest('.ProseMirror') && at.closest('input, textarea, [contenteditable="true"], .monaco-editor') !== null;
};

function onKey(event: KeyboardEvent) {
  if (event.key !== ' ' || !event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (!isOpen.value && isWritingElsewhere()) return;
  event.preventDefault();
  isOpen.value = !isOpen.value;
}
onMounted(() => window.addEventListener('keydown', onKey));
onUnmounted(() => window.removeEventListener('keydown', onKey));
</script>
