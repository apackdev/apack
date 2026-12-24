<template>
  <Banner v-if="settings.isPaused" tone="warning" role="status">
    All flows are paused. Runs wait before their next step, and scheduled runs are skipped until you resume.
    <template #actions><Button size="sm" :icon="Play" @click="set({ path: ['isPaused'], value: false })">Resume</Button></template>
  </Banner>
</template>

<script setup lang="ts">
import Banner from '@apackdev/ui/design/Banner';
import Button from '@apackdev/ui/design/Button';
import { Play } from 'lucide-vue-next';
import { useFeature, useSettings } from '#generated/fe.ts';

/** Says that nothing runs, wherever a person may wonder why, and ends it */
const { settings } = useFeature('flows');
const { set } = useSettings('flows');
</script>
