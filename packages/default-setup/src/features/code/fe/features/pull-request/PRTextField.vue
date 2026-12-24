<template>
  <div
    class="pr-text-field overflow-y-auto rounded-md border border-line-strong bg-raised transition-colors duration-fast focus-within:border-accent focus-within:ring-1 focus-within:ring-accent"
  >
    <TiptapEditor v-model="text" mode="editor" :label="label" :placeholder="placeholder" />
  </div>
</template>

<script setup lang="ts">
import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';

/** A description or a comment, being written. It grows with its text, up to the height its class gives it */
const text = defineModel<string>({ required: true });
defineProps<{ label: string; placeholder?: string }>();
</script>

<style scoped>
/* As small as the rest of the panel and with a field's edges, where the theme of the text is that of a page */
.pr-text-field :deep(.ProseMirror) {
  min-height: 3rem;
  padding: 0.375rem 0.5rem;
  font-size: 0.75rem;
}
.pr-text-field :deep(.ProseMirror img) {
  width: auto;
  max-height: 150px;
  object-fit: contain;
}
</style>
