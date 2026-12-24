<template>
  <DocumentCard :icon="FileText" :title="artifact.title || 'Text'" :text="text" empty-text="This artifact is empty." plain />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { FileText } from 'lucide-vue-next';
import type { ArtifactItem } from '@apackdev/sdk/artifacts';
import DocumentCard from './document-card.vue';

const props = defineProps<{
  artifact: ArtifactItem;
}>();

/** What it holds, written out as JSON when that is no text: this viewer also shows the kinds no pack draws */
const text = computed(() => {
  const { content } = props.artifact;
  if (typeof content === 'string') return content;
  return content == null ? '' : JSON.stringify(content, null, 2);
});
</script>
