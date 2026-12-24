<template>
  <div class="flex flex-col gap-5 p-3">
    <TextArea label="What it is for" :model-value="document.description ?? ''" @update:model-value="describe" />
    <section aria-labelledby="flow-runs">
      <h3 id="flow-runs" class="mb-1 text-sm font-medium">What it did</h3>
      <RunRows v-if="runs.data?.length" :runs="runs.data" :catalog="catalog" is-of-one-flow :shown="shown" @open="emit('show', $event)" />
      <p v-else-if="runs.data" class="text-xs text-fg-subtle">It hasn't run yet.</p>
      <LoadState v-else :of="runs" what="the runs" />
    </section>
  </div>
</template>

<script setup lang="ts">
import LoadState from '@apackdev/ui/design/LoadState';
import TextArea from '@apackdev/ui/design/TextArea';
import { useFeature } from '#generated/fe.ts';
import RunRows from '../RunRows.vue';
import { useEditor } from './use-editor.ts';

/** What is beside the flow while no card is chosen: what it is for, and its newest runs, each of which can be shown on the cards */
const props = defineProps<{ id: string; /** The run that is shown */ shown?: string }>();
const emit = defineEmits<{ show: [run: string] }>();

const { document, catalog, edit } = useEditor();
const runs = useFeature('flows').view.runs(() => ({ flow: props.id, limit: 20 }));

function describe(text: string) {
  const { label, triggers } = document.value;
  edit({ label, ...(text !== '' && { description: text }), triggers }, 'description');
}
</script>
