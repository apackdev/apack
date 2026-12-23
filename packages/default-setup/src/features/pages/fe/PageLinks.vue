<template>
  <ContextMenu :items="menuOf" label="What to do with it">
    <ul :class="wide && 'grid grid-cols-2 gap-x-4'">
      <li v-for="page in shown" :key="page.id" class="min-w-0" :data-page="page.id">
        <RowButton :current="page.id === current" @click="pages.open(page.id)">
          <template #icon><PageIcon :page="page" /></template>
          {{ titleOf(page) }}
          <template v-if="wide && page.seenAt" #after>{{ formatRelativeTime(page.seenAt, now) }}</template>
        </RowButton>
      </li>
    </ul>
  </ContextMenu>
</template>

<script setup lang="ts">
import { useNow } from '@apackdev/ui/composables/useNow';
import ContextMenu from '@apackdev/ui/design/ContextMenu';
import RowButton from '@apackdev/ui/design/RowButton';
import { formatRelativeTime } from '@apackdev/ui/format';
import type { PageId } from '../entities.ts';
import { titleOf } from '../tree.ts';
import type { ListedPage } from '../views.ts';
import { pageMenu } from './menus.ts';
import PageIcon from './PageIcon.vue';
import { usePages } from './pages.ts';

defineProps<{
  shown: readonly (ListedPage & { seenAt?: number })[];
  /** The one that is open */
  current?: PageId;
  /** In two columns, each with when it was open last */
  wide?: boolean;
}>();

const pages = usePages();
const now = useNow();

function menuOf(clicked: Element) {
  const page = pages.tree.value.page(clicked.closest<HTMLElement>('[data-page]')?.dataset.page ?? '');
  return page ? pageMenu(pages, page) : [];
}
</script>
