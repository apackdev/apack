<template>
  <Popover label="Bookmarks" align="end" content-class="w-80">
    <template #trigger><IconButton :icon="BookmarkIcon" label="Bookmarks" /></template>
    <template #default="{ close }">
      <EmptyState v-if="bookmarks.length === 0" title="No bookmarks yet" text="The star beside the address bookmarks a page." />
      <ul v-else class="min-h-0 overflow-y-auto p-1">
        <li v-for="bookmark in bookmarks" :key="bookmark.id" class="flex items-center gap-1 rounded pr-1 hover:bg-hover">
          <button
            type="button"
            class="flex min-w-0 flex-1 items-center gap-2 rounded px-2 py-1.5 text-left"
            @click="
              close();
              emit('go', bookmark.url);
            "
          >
            <SiteIcon :src="bookmark.icon" />
            <span class="min-w-0">
              <span class="block truncate text-sm text-fg">{{ tabName(bookmark) }}</span>
              <span class="block truncate text-xs text-fg-muted">{{ shownAddress(bookmark.url) }}</span>
            </span>
          </button>
          <IconButton
            :icon="X"
            :label="`Remove bookmark ${tabName(bookmark)}`"
            size="sm"
            side="left"
            @click="emit('remove', bookmark.url)"
          />
        </li>
      </ul>
    </template>
  </Popover>
</template>

<script setup lang="ts">
import { Bookmark as BookmarkIcon, X } from 'lucide-vue-next';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import Popover from '@apackdev/ui/design/Popover';
import { shownAddress } from '../../address.ts';
import { tabName, type Bookmark } from '../tabs.ts';
import SiteIcon from './SiteIcon.vue';

defineProps<{ bookmarks: readonly Bookmark[] }>();
const emit = defineEmits<{ go: [url: string]; remove: [url: string] }>();
</script>
