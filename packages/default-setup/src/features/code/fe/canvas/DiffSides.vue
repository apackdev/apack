<template>
  <div v-if="diff.isImage" class="flex h-full divide-x divide-line bg-surface">
    <figure v-for="side in pictures" :key="side.name" class="flex min-w-0 flex-1 flex-col">
      <figcaption class="shrink-0 border-b border-line px-3 py-1.5 text-xs text-fg-subtle">{{ side.name }}</figcaption>
      <div class="flex min-h-0 flex-1 items-center justify-center overflow-auto p-6">
        <img v-if="side.content" :src="side.content" :alt="side.name" class="max-h-full max-w-full object-contain" />
        <span v-else class="text-sm italic text-fg-subtle">{{ side.none }}</span>
      </div>
    </figure>
  </div>
  <!-- A box of its own: the layer of the line numbers is taller than the editor and slides upward as it scrolls, and would
       be drawn over what stands above it without something to clip it -->
  <div v-else class="h-full overflow-hidden">
    <DiffEditor
      ref="diffEditor"
      :original="diff.originalContent ?? ''"
      :modified="text ?? diff.modifiedContent"
      :language="getLanguageFromPath(diff.path)"
      :readonly="text === undefined"
      :label="`Changes to ${lastNameOf(diff.path)}`"
      :options="{ wordWrap: 'off' }"
      @update:modified="(typed) => emit('typed', typed)"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, useTemplateRef } from 'vue';
import type { Read } from '@apackdev/state';
import DiffEditor from '@apackdev/ui/design/DiffEditor';
import { getLanguageFromPath } from '@apackdev/ui/monaco/languages';
import type { GitDiff } from '#features/sourceControl/be/types.ts';
import { lastNameOf } from '../utils/file-paths.ts';

/** A file before and after a change, as two texts or two pictures */
const props = defineProps<{
  diff: Read<GitDiff>;
  /** The changed text as it is typed in here. Left out, the change is only read */
  text?: string;
}>();

const emit = defineEmits<{
  typed: [text: string];
  /** It goes, with this line of the changed text at its top */
  leave: [place: { path: string; line: number }];
}>();

const diffEditor = useTemplateRef('diffEditor');
/** Monaco's editor of the changed text, once it is made */
const editor = computed(() => diffEditor.value?.editor?.getModifiedEditor());
defineExpose({ editor });

const pictures = computed(() => [
  { name: 'Original', content: props.diff.originalContent, none: 'File added' },
  { name: 'Modified', content: props.diff.modifiedContent, none: 'File deleted' },
]);

onBeforeUnmount(() => {
  const line = editor.value?.getVisibleRanges()[0]?.startLineNumber;
  if (line !== undefined) emit('leave', { path: props.diff.path, line });
});
</script>
