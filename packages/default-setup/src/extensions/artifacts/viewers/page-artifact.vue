<template>
  <DocumentCard
    :icon="NotebookText"
    :title="page ? titleOf(page) : artifact.title || 'Page'"
    :text="page?.content ?? ''"
    :empty-text="page === undefined ? '' : page ? 'This page is empty.' : 'This page was deleted or is in the trash.'"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { NotebookText } from 'lucide-vue-next';
import type { ArtifactItem } from '@apackdev/sdk/artifacts';
import type { PageId } from '#features/pages/entities.ts';
import { titleOf } from '#features/pages/tree.ts';
import { useFeature } from '#generated/fe.ts';
import DocumentCard from './document-card.vue';

const props = defineProps<{
  /** The id of a page, which is read as it now is */
  artifact: ArtifactItem<PageId>;
}>();

const read = useFeature('pages').view.byId(() => ({ id: props.artifact.content }));
/** Nothing until it is read. One in the trash is gone to whoever reads the thread */
const page = computed(() => (read.data?.trashedAt === undefined ? read.data : null));
</script>
