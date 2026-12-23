<script setup lang="ts">
import { useDraft } from '@apackdev/sdk/fe';
// Bundled into this pack (`build.bundleUi`); ProseMirror and tiptap's core still come from the app
import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';
// A component whose classes are the app's own names, which this pack's build makes the CSS of
import Button from '@apackdev/ui/design/Button';

const note = useDraft(() => ({ text: 'Bundled editor' }));
</script>

<template>
  <div v-if="note.fields" data-testid="scribbles-canvas" class="flex flex-col gap-3 p-[13px]">
    <div data-testid="scribbles-editor">
      <TiptapEditor v-model="note.fields.text" mode="editor" />
    </div>
    <p data-testid="scribbles-text" class="text-sm">{{ note.fields.text }}</p>
    <Button data-testid="scribbles-button" variant="solid" tone="accent">Themed</Button>
  </div>
</template>
