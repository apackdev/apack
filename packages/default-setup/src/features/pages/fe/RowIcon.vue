<template>
  <PageIcon v-if="'page' in item" :page="item.page" />
  <component :is="icon" v-else :size="14" class="shrink-0 text-fg-subtle" aria-hidden="true" />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { FileCode, FileText, Folder, FolderOpen } from 'lucide-vue-next';
import type { Item } from './nodes.ts';
import PageIcon from './PageIcon.vue';

const props = defineProps<{ item: Item; isOpen: boolean }>();

const icon = computed(() => {
  if ('page' in props.item) return FileText;
  const { kind } = props.item.entry;
  if (kind === 'folder') return props.isOpen ? FolderOpen : Folder;
  return kind === 'other' ? FileCode : FileText;
});
</script>
