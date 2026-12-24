<template>
  <div class="flex h-full min-h-0" :class="pages.settings.tasksAt === 'right' && 'flex-row-reverse'">
    <TaskList v-if="list" :key="list.id" :list="list" :current="page?.id" />
    <div class="flex h-full min-w-0 flex-1 flex-col">
      <!-- An error says so over the page, which stays with its cursor and all that can be undone in it -->
      <LoadState :of="shown" what="the page" />
      <div v-if="page !== undefined" class="min-h-0 flex-1">
        <EmptyState
          v-if="page === null"
          title="This page was deleted"
          text="It is gone for good, and so are the pages that were under it."
          :icon="FileX"
        >
          <Button @click="pages.place.home()">All pages</Button>
        </EmptyState>
        <DiskFolder v-else-if="page.path !== undefined && page.trashedAt === undefined" :key="page.id" :page="page" />
        <PageEditor v-else :key="page.id" :page="page" :is-beside-tasks="list !== undefined" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue';
import { FileX } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import LoadState from '@apackdev/ui/design/LoadState';
import type { PageId } from '../entities.ts';
import { taskListOf } from '../tree.ts';
import DiskFolder from './DiskFolder.vue';
import PageEditor from './PageEditor.vue';
import { usePages } from './pages.ts';
import TaskList from './TaskList.vue';

const props = defineProps<{
  id: PageId;
  /** A task by itself, without its list */
  alone?: boolean;
}>();

const pages = usePages();
const { shown } = pages;
const page = computed(() => shown.data);
/** Of the page that is drawn, which is still the one before while the next is read */
const list = computed(() => (page.value && !props.alone ? taskListOf(pages.tree.value, page.value.id) : undefined));

watch(
  () => props.id,
  (id) => void pages.run.seen({ id }),
  { immediate: true },
);
</script>
