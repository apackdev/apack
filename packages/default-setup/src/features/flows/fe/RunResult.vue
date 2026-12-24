<template>
  <div class="flex flex-col gap-3">
    <p class="flex items-center gap-2 text-sm text-fg-muted" role="status">
      <RunState :status="run.status" />
      {{ (run.status === 'active' && run.kind === 'step' && run.progress) || STATUS_WORDS[run.status] }}
      <span class="text-xs tabular-nums text-fg-subtle">{{ formatDuration(took) }}</span>
    </p>
    <p v-if="run.error" role="alert" class="whitespace-pre-wrap break-words rounded-md bg-danger/10 px-2.5 py-2 text-sm text-danger">
      {{ run.error }}
    </p>
    <section v-for="part in parts" :key="part.label" class="min-w-0">
      <h4 class="mb-1 text-xs font-medium text-fg-muted">{{ part.label }}</h4>
      <ResultValue :value="keptOf(part.value)" />
      <p v-if="isTruncated(part.value)" class="mt-1 text-xs text-fg-subtle">It was too long to keep: this is its beginning.</p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { RunTree } from '@apackdev/sdk/services';
import { isTruncated } from '@apackdev/sdk/utils/pure';
import { useNow } from '@apackdev/ui/composables/useNow';
import { formatDuration } from '@apackdev/ui/format';
import ResultValue from '#features/scripts/shared/ResultValue.vue';
import { keptOf, splitAnswer, STATUS_WORDS } from '../model/run-tree.ts';
import RunState from './RunState.vue';

/** What became of a step, or of a whole run: how it ended, what it was given and what it answered */
const props = defineProps<{ run: RunTree }>();

const now = useNow(() => (props.run.status === 'active' ? 1_000 : 60_000));
const took = computed(() => (props.run.completedAt ?? Math.max(now.value, props.run.startedAt)) - props.run.startedAt);

const parts = computed(() => {
  const { run } = props;
  const given = run.kind === 'flow' ? { label: 'What happened', value: run.event?.payload } : { label: 'It was given', value: run.input };
  // Why a step failed is said above. Its result only says it again
  const answered = run.error === undefined ? splitAnswer(run) : {};
  return [given, { label: 'It answered', value: answered.main }, { label: 'About its answer', value: answered.rest }].filter(
    ({ value }) => value !== undefined,
  );
});
</script>
