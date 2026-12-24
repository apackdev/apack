<template>
  <!-- As much as there is width for. The buttons are for the pointer: the row's menu does the same, and opens by key -->
  <span class="ml-auto flex shrink-0 items-center gap-2">
    <ThreadTags v-if="!isTall" :tags="thread.tags" :known="settings?.tags" class="hidden max-w-72 @2xl:flex" />
    <time
      class="hidden min-w-14 whitespace-nowrap text-right text-xs tabular-nums text-fg-subtle @sm:block"
      :datetime="new Date(thread.usedAt).toISOString()"
      :title="`Last used: ${formatDateTime(thread.usedAt)}`"
      >{{ lastUsed }}</time
    >
    <span v-if="!isTall" class="hidden w-28 @2xl:block">
      <Menu :items="statusEntries([thread], settings)">
        <Button variant="ghost" size="sm" tabindex="-1" class="max-w-full !px-1" :aria-label="`Status: ${thread.status}`">
          <Badge :color="colorOfStatus" class="!shrink">{{ thread.status }}</Badge>
        </Button>
      </Menu>
    </span>
    <Pin v-if="thread.pinned" :size="12" class="text-fg-subtle @sm:hidden" role="img" aria-label="Pinned" />
    <span class="flex items-center">
      <IconButton
        v-if="!thread.archived"
        :icon="Pin"
        :label="thread.pinned ? 'Unpin' : 'Pin'"
        :tone="thread.pinned ? 'accent' : 'neutral'"
        :class="['hidden @sm:inline-flex', !thread.pinned && ON_HOVER]"
        size="sm"
        tabindex="-1"
        @click="setPinned([thread], !thread.pinned)"
      />
      <IconButton
        :icon="opens === 'chat' ? FileText : MessageSquare"
        :label="opens === 'chat' ? 'Open details' : 'Open chat'"
        :class="['hidden group-hover/row:inline-flex @sm:inline-flex', ON_HOVER]"
        size="sm"
        tabindex="-1"
        @click="emit('other')"
      />
      <IconButton
        :icon="thread.archived ? ArchiveRestore : Archive"
        :label="thread.archived ? 'Unarchive' : isAsked ? 'Archive…' : 'Archive'"
        :class="['hidden @sm:inline-flex', thread.pinned ? 'invisible' : ON_HOVER]"
        size="sm"
        tabindex="-1"
        @click="thread.archived ? bringBack([thread]) : archive([thread], isAsked)"
      />
      <slot />
    </span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Archive, ArchiveRestore, FileText, MessageSquare, Pin } from 'lucide-vue-next';
import Badge from '@apackdev/ui/design/Badge';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import Menu from '@apackdev/ui/design/Menu';
import { formatDate, formatDateTime, formatTime } from '@apackdev/ui/format';
import type { ThreadRow } from '#features/threads/be/thread-list.ts';
import type { ThreadsSettings } from '../../be/types.ts';
import { archive, bringBack, setPinned } from '../thread-actions.ts';
import { statusEntries } from '../thread-menu.ts';
import ThreadTags from './ThreadTags.vue';

/** What stands at the end of a thread's row */
const props = defineProps<{
  thread: ThreadRow;
  settings: ThreadsSettings | undefined;
  /** What a press on the row opens. A button opens the other */
  opens: 'chat' | 'details';
  /** The row's second line has its tags, and it stands under its status */
  isTall?: boolean;
}>();
const emit = defineEmits<{ /** What a press on the row doesn't open is to be opened */ other: [] }>();
defineSlots<{ /** A button that only this list has */ default?(): unknown }>();

const ON_HOVER = 'opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100';

const isAsked = computed(() => !props.settings?.skipArchiveConfirm);
const colorOfStatus = computed(() => props.settings?.statuses.find(({ label }) => label === props.thread.status)?.color);

const lastUsed = computed(() => {
  const { usedAt } = props.thread;
  const isToday = new Date(usedAt).toDateString() === new Date().toDateString();
  return isToday ? formatTime(usedAt) : formatDate(usedAt);
});
</script>
