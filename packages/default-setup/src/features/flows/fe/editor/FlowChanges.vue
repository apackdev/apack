<template>
  <div class="flex min-h-0 flex-col">
    <div class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-3 py-1.5 text-xs text-fg-subtle">
      <span class="min-w-0 flex-1">{{ words }}. What is on the screen is what is marked in green.</span>
      <slot />
    </div>
    <DiffEditor
      class="min-h-0 flex-1"
      :original="written(before)"
      :modified="written(document)"
      language="json"
      readonly
      inline
      :label="words"
    />
  </div>
</template>

<script setup lang="ts">
import type { FlowDocument } from '@apackdev/sdk/define';
import DiffEditor from '@apackdev/ui/design/DiffEditor';
import { documentOf } from '../../model/items.ts';
import { useEditor } from './use-editor.ts';

/** The flow on the screen beside another state of it, as the text each is exported as */
defineProps<{ /** Which other state that is */ words: string; before: FlowDocument }>();
defineSlots<{ /** What can be done about it */ default?(): unknown }>();

const { document } = useEditor();
const written = (flow: FlowDocument) => JSON.stringify(documentOf(flow), null, 2);
</script>
