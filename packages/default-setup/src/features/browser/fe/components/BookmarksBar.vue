<template>
  <ContextMenu :items="menuOf" label="Bookmark actions">
    <nav aria-label="Bookmarks" class="scrollbar-none flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-line px-2 py-1">
      <Button
        v-for="bookmark in bookmarks"
        :key="bookmark.id"
        variant="ghost"
        size="sm"
        class="max-w-44 shrink-0"
        :title="bookmark.url"
        :data-url="bookmark.url"
        @click="emit('go', bookmark.url)"
      >
        <SiteIcon :src="bookmark.icon" />
        <span class="truncate">{{ tabName(bookmark) }}</span>
      </Button>
    </nav>
  </ContextMenu>
</template>

<script setup lang="ts">
import { AppWindow, X } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import ContextMenu from '@apackdev/ui/design/ContextMenu';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import { tabName, type Bookmark } from '../tabs.ts';
import SiteIcon from './SiteIcon.vue';

defineProps<{ bookmarks: readonly Bookmark[] }>();

const emit = defineEmits<{
  go: [url: string];
  /** In a tab of its own */
  open: [url: string];
  remove: [url: string];
}>();

function menuOf(clicked: Element): MenuItem[] {
  const url = clicked.closest<HTMLElement>('[data-url]')?.dataset.url;
  if (url === undefined) return [];
  return [
    { label: 'Open in new tab', icon: AppWindow, run: () => emit('open', url) },
    { separator: true },
    { label: 'Remove bookmark', icon: X, danger: true, run: () => emit('remove', url) },
  ];
}
</script>
