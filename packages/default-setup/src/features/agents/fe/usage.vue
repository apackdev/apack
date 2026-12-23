<template>
  <UsageReport v-if="usage.data" :usage="usage.data" :name-of="nameOf" @open-thread="openEntity" />
  <EmptyState v-else-if="usage.status === 'error'" title="What the agents took can't be read" :text="usage.error" />
  <div v-else class="flex justify-center py-10"><Spinner label="Adding up what the agents took" class="text-fg-muted" /></div>
</template>

<script setup lang="ts">
// What the agents took over the last days, in their settings
import { ref, watch } from 'vue';
import { openEntity } from '@apackdev/sdk/fe';
import EmptyState from '@apackdev/ui/design/EmptyState';
import Spinner from '@apackdev/ui/design/Spinner';
import { useFeature } from '#generated/fe.ts';
import { useAgentName } from '../agent-name.ts';
import UsageReport from './usage/UsageReport.vue';

const startOfToday = () => new Date().setHours(0, 0, 0, 0);

const today = ref(startOfToday());
const usage = useFeature('agents').view.usage(() => ({ today: today.value }), { keepPrevious: true });
// Left open over midnight it goes on to the new day with the first turn of it
watch(
  () => usage.data,
  () => {
    today.value = startOfToday();
  },
);

const nameOf = useAgentName();
</script>
