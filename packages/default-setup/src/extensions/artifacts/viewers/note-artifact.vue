<template>
  <DocumentCard
    :icon="StickyNote"
    :title="note?.title || artifact.title || 'Note'"
    :text="note?.content ?? ''"
    :empty-text="note ? 'This note is empty.' : 'This note is not there any more.'"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { StickyNote } from 'lucide-vue-next';
import type { ArtifactItem } from '@apackdev/sdk/artifacts';
import { useFeature } from '#generated/fe.ts';
import DocumentCard from './document-card.vue';

const props = defineProps<{
  /** The id of a note, which is read from the notes as it now is */
  artifact: ArtifactItem<string | { noteId?: string }>;
}>();

const noteId = computed(() =>
  typeof props.artifact.content === 'string' ? props.artifact.content : (props.artifact.content?.noteId ?? ''),
);

const noteView = useFeature('notes').view.note(() => (noteId.value ? { id: noteId.value as never } : null));
const note = computed(() => noteView.data ?? undefined);
</script>
