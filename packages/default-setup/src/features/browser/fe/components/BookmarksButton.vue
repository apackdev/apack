<template>
  <Popover label="Bookmarks" align="end" content-class="w-80">
    <template #trigger><IconButton :icon="BookmarkIcon" label="Bookmarks" /></template>
    <template #default="{ close }">
      <EmptyState
        v-if="bookmarks.length === 0"
        title="No bookmarks yet"
        text="To add one, open a page and click the star next to its address."
      />
      <ul v-else class="min-h-0 overflow-y-auto p-1">
        <li v-for="bookmark in bookmarks" :key="bookmark.id" class="flex items-center gap-1 pr-1">
          <RowButton
            class="flex-1"
            @click="
              close();
              emit('go', bookmark.url);
            "
          >
            <template #icon><SiteIcon :src="bookmark.icon" /></template>
            <span class="block truncate text-fg">{{ tabName(bookmark) }}</span>
            <span class="block truncate text-xs text-fg-muted">{{ shownAddress(bookmark.url) }}</span>
          </RowButton>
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
import RowButton from '@apackdev/ui/design/RowButton';
import { shownAddress } from '../../address.ts';
import { tabName, type Bookmark } from '../tabs.ts';
import SiteIcon from './SiteIcon.vue';

defineProps<{ bookmarks: readonly Bookmark[] }>();
const emit = defineEmits<{ go: [url: string]; remove: [url: string] }>();
</script>
