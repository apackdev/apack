<template>
  <div class="min-h-0 flex-1 overflow-y-auto p-2">
    <LoadState inset :of="[runs, catalog]" what="the runs" />
    <template v-if="runs.data && catalog.data">
      <EmptyState v-if="runs.data.length === 0" :icon="History" title="No runs yet" text="Runs are kept here for 30 days." />
      <RunRows ref="rows" :runs="runs.data" :catalog="catalog.data" @open="emit('open', $event)" />
      <Button v-if="runs.data.length === limit" size="sm" variant="ghost" class="mt-1" @click="limit += PAGE">Show more</Button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, useTemplateRef, watch } from 'vue';
import { focusUnlessCovered } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import LoadState from '@apackdev/ui/design/LoadState';
import { History } from 'lucide-vue-next';
import { useFeature } from '#generated/fe.ts';
import RunRows from './RunRows.vue';
import { useSeen } from './use-seen.ts';

/** What every flow did, as it goes on */
const props = defineProps<{
  /** The one that is open over the list, which is read again once the person comes back to it */
  opened: string | undefined;
}>();
const emit = defineEmits<{ open: [id: string] }>();

const PAGE = 50;
const limit = ref(PAGE);

const { view } = useFeature('flows');
const runs = view.runs(() => (props.opened === undefined ? { limit: limit.value } : undefined), { keepPrevious: true });
const catalog = view.catalog();
useSeen(
  () => undefined,
  () => runs.data,
);

/** The keys are then on the run the person comes from */
let left: string | undefined;
watch(
  () => props.opened,
  (_now, before) => (left = before),
);
const rows = useTemplateRef('rows');
watch(rows, (drawn) => focusUnlessCovered(() => left !== undefined && drawn?.focus(left)));
</script>
