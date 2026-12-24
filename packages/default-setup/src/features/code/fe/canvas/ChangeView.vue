<template>
  <LoadState v-if="!diff" :of="{ error: change?.data.failure, refresh: () => send({ type: 'READ' }) }" :what="name" />
  <ConflictView
    v-else-if="diff.conflict"
    :path="diff.path"
    :conflict="diff.conflict"
    @resolve="(strategy) => ask({ type: 'RESOLVE', strategy })"
  />
  <div v-else class="flex h-full flex-col overflow-hidden">
    <OtherEncodingNote v-if="diff.isOtherEncoding" />
    <DiffHunkBar
      v-if="hunks.length > 0"
      :hunks="hunks"
      :staged="diff.staged"
      :unsaved="isTyped"
      :busy="change?.pending.hunk === true"
      @reveal="(line) => sides?.editor?.revealLineInCenter(line)"
      @apply="(hunk) => ask({ type: 'APPLY_HUNK', hunk: hunk.id })"
    />
    <DiffSides
      ref="sides"
      class="min-h-0 flex-1"
      :diff="diff"
      :text="text?.text"
      @typed="(typed) => send({ type: 'TYPED', text: typed })"
      @leave="(place) => emit('leave', place)"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import LoadState from '@apackdev/ui/design/LoadState';
import { useState } from '#generated/fe.ts';
import { isUnsaved } from '../tabs/edited-text.ts';
import ConflictView from './ConflictView.vue';
import DiffHunkBar from './DiffHunkBar.vue';
import DiffSides from './DiffSides.vue';
import OtherEncodingNote from './OtherEncodingNote.vue';

/** What was changed in a file of the working tree, or of it what is staged */
const props = defineProps<{ /** Its tab's */ id: string; name: string }>();
const emit = defineEmits<{ leave: [place: { path: string; line: number }] }>();

const { child } = useState('code');
const { state: change, send } = useState(() => child('diff', props.id));
const { send: sendCommit } = useState(() => child('commit'));
const diff = computed(() => change.value?.data.diff);
const text = computed(() => change.value?.data.text);
const isTyped = computed(() => text.value !== undefined && isUnsaved(text.value));

/** The pieces of it that can be staged one at a time */
const hunks = computed(() => (diff.value?.hunks ?? []).filter((hunk) => !change.value?.data.applied.includes(hunk.id)));

/** What went wrong before it was asked is no longer said in Source Control */
function ask(event: Parameters<typeof send>[0]) {
  sendCommit({ type: 'commit.DISMISS_ERROR' });
  send(event);
}

const sides = useTemplateRef('sides');
defineExpose({ editor: computed(() => sides.value?.editor) });
</script>
