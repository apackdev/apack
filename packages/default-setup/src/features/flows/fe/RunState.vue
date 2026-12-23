<template>
  <Tooltip :text="error ?? words" :repeats="!error">
    <span role="img" :aria-label="words" class="inline-flex shrink-0">
      <Spinner v-if="status === 'active'" size="sm" class="text-accent" />
      <component :is="ICONS[status].icon" v-else :size="14" :class="ICONS[status].color" aria-hidden="true" />
    </span>
  </Tooltip>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { RunStatus } from '@apackdev/sdk/services';
import Spinner from '@apackdev/ui/design/Spinner';
import Tooltip from '@apackdev/ui/design/Tooltip';
import { CircleAlert, CircleCheck, CircleSlash } from 'lucide-vue-next';
import { STATUS_WORDS } from '../model/run-tree.ts';

/** Where a run or a step of it is, as an icon that says it, and why it failed */
const props = defineProps<{ status: RunStatus; error?: string }>();

const ICONS = {
  completed: { icon: CircleCheck, color: 'text-success' },
  failed: { icon: CircleAlert, color: 'text-danger' },
  stopped: { icon: CircleSlash, color: 'text-fg-subtle' },
};
const words = computed(() => STATUS_WORDS[props.status]);
</script>
