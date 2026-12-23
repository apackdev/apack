<template>
  <div
    v-if="settings.isPaused"
    role="status"
    class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-warning/10 px-3 py-1.5 text-sm text-warning"
  >
    <span>All flows are paused. What starts one waits, and so does every run before its next step.</span>
    <Button size="sm" :icon="Play" @click="set({ path: ['isPaused'], value: false })">Resume</Button>
  </div>
</template>

<script setup lang="ts">
import Button from '@apackdev/ui/design/Button';
import { Play } from 'lucide-vue-next';
import { useFeature, useSettings } from '#features/scripts/window.ts';

/** Says that nothing runs, wherever a person may wonder why, and ends it */
const { settings } = useFeature('flows');
const { set } = useSettings('flows');
</script>
