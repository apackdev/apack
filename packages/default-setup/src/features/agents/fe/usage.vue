<template>
  <div>
    <LoadState inset :of="usage" what="the usage" />
    <UsageReport v-if="usage.data" :usage="usage.data" :name-of="nameOf" @open-thread="openEntity" />
  </div>
</template>

<script setup lang="ts">
// What the agents took over the last days, in their settings
import { ref, watch } from 'vue';
import { openEntity } from '@apackdev/sdk/fe';
import LoadState from '@apackdev/ui/design/LoadState';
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
