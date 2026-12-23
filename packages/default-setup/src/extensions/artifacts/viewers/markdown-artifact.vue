<template>
  <DocumentCard :icon="BookText" :title="artifact.title || 'Markdown'" :text="text" empty-text="This document is empty." />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { BookText } from 'lucide-vue-next';
import type { ArtifactItem } from '@apackdev/sdk/artifacts';
import DocumentCard from './document-card.vue';

const props = defineProps<{
  artifact: ArtifactItem<string | { notes?: string }>;
}>();

const text = computed(() => (typeof props.artifact.content === 'string' ? props.artifact.content : (props.artifact.content?.notes ?? '')));
</script>
