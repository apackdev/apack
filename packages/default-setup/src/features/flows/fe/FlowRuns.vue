<template>
  <div class="min-h-0 flex-1 overflow-y-auto p-2">
    <template v-if="runs.data && catalog.data">
      <EmptyState
        v-if="runs.data.length === 0"
        :icon="History"
        title="Nothing has run yet"
        text="What a flow did is kept here for 30 days."
      />
      <RunRows :runs="runs.data" :catalog="catalog.data" @open="emit('open', $event)" />
      <Button v-if="runs.data.length === limit" size="sm" variant="ghost" class="mt-1" @click="limit += PAGE">Show more</Button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import { History } from 'lucide-vue-next';
import { useFeature } from '#generated/fe.ts';
import RunRows from './RunRows.vue';
import { useSeen } from './use-seen.ts';

/** What every flow did, as it goes on */
const emit = defineEmits<{ open: [id: string] }>();

const PAGE = 50;
const limit = ref(PAGE);

const { view } = useFeature('flows');
const runs = view.runs(() => ({ limit: limit.value }), { keepPrevious: true });
const catalog = view.catalog();
useSeen(
  () => undefined,
  () => runs.data,
);
</script>
