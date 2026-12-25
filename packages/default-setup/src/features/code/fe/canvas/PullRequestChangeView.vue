<template>
  <DiffSides v-if="change?.data.diff" ref="sides" :diff="change.data.diff" @leave="(place) => emit('leave', place)" />
  <div v-else-if="change?.data.isMissing" class="flex h-full items-center justify-center bg-surface">
    <EmptyState data-testid="pr-content-missing" :icon="CloudDownload" :title="`${name} hasn't been downloaded`" :text="missing">
      <Button size="sm" data-testid="pr-fetch-missing" :loading="change.pending.read" @click="send({ type: 'FETCH_MISSING' })">
        Download
      </Button>
    </EmptyState>
  </div>
  <LoadState v-else :of="{ error: change?.data.failure, refresh: () => send({ type: 'READ' }) }" :what="name" />
</template>

<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { CloudDownload } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import LoadState from '@apackdev/ui/design/LoadState';
import { useState } from '#generated/fe.ts';
import DiffSides from './DiffSides.vue';

/** What a pull request changes in a file */
const props = defineProps<{ /** Its tab's */ id: string; name: string }>();
const emit = defineEmits<{ leave: [place: { path: string; line: number }] }>();

const { child } = useState('code');
const { state: change, send } = useState(() => child('pullRequestDiff', props.id));
const missing = computed(
  () => `This repository is a partial clone, and it doesn't have the version of ${change.value?.data.of.path} that is needed here.`,
);

const sides = useTemplateRef('sides');
defineExpose({ editor: computed(() => sides.value?.editor) });
</script>
