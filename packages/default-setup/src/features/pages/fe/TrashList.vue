<template>
  <div class="mx-auto flex h-full w-full max-w-2xl flex-col px-6">
    <header class="flex items-center gap-2 pb-3 pt-10">
      <div class="min-w-0 flex-1">
        <h1 class="text-xl font-semibold text-fg">Trash</h1>
        <p class="text-sm text-fg-muted">A page stays here for a week, with the pages that were under it.</p>
      </div>
      <Button v-if="trashed.length > 0" :icon="Trash2" @click="pages.emptyTrash()">Empty trash</Button>
    </header>
    <LoadState v-if="!view.data" :of="view" what="the trash" />
    <EmptyState v-else-if="trashed.length === 0" title="Nothing in the trash" :icon="Trash2" />
    <ul v-else class="min-h-0 flex-1 overflow-y-auto pb-10">
      <li v-for="page in trashed" :key="page.id" class="flex items-center gap-1 py-0.5">
        <RowButton class="flex-1" @click="pages.open(page.id)">
          <template #icon><PageIcon :page="page" /></template>
          {{ titleOf(page) }}
          <span v-if="page.under > 0" class="text-xs text-fg-subtle">and {{ formatCount(page.under, 'page') }} under it</span>
          <template #after>{{ formatRelativeTime(page.trashedAt, now) }}</template>
        </RowButton>
        <IconButton :icon="Undo2" :label="`Restore ${titleOf(page)}`" @click="pages.restore([page.id])" />
        <IconButton :icon="X" tone="danger" :label="`Delete ${titleOf(page)} for good`" @click="pages.destroy(page)" />
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Trash2, Undo2, X } from 'lucide-vue-next';
import { useNow } from '@apackdev/ui/composables/useNow';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import LoadState from '@apackdev/ui/design/LoadState';
import RowButton from '@apackdev/ui/design/RowButton';
import { formatCount, formatRelativeTime } from '@apackdev/ui/format';
import { titleOf } from '../tree.ts';
import PageIcon from './PageIcon.vue';
import { usePages } from './pages.ts';

const pages = usePages();
const now = useNow();
const view = pages.inTrash;
const trashed = computed(() => view.data ?? []);
</script>
