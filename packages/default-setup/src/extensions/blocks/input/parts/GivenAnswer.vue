<template>
  <p v-if="isSkipped" class="text-sm text-fg-muted">Skipped</p>
  <div v-else class="flex items-start gap-1.5 text-sm text-fg-muted">
    <component
      :is="isNo ? X : Check"
      :size="14"
      class="mt-0.5 shrink-0"
      :class="isNo ? 'text-danger' : 'text-success'"
      aria-hidden="true"
    />
    <p class="min-w-0 whitespace-pre-wrap break-words"><template v-if="lead">{{ `${lead} ` }}</template><slot>{{ said }}</slot></p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Check, X } from 'lucide-vue-next';
import type { BlockResponse } from '#features/threads/be/types.ts';

/** What was answered to a block, in the place of what it was answered with */
const { response, nameOf = (answer) => answer } = defineProps<{
  /** The answer, where it is shown as it was given */
  response?: BlockResponse;
  /** What an answer stands for that is an id */
  nameOf?: (answer: string) => string;
  /** What the answer is, before it */
  lead?: string;
  /** It turned down what was asked */
  isNo?: boolean;
}>();

defineSlots<{ /** The answer in other words */ default?(): unknown }>();

const isSkipped = computed(() => typeof response === 'object' && 'cancelled' in response);
const said = computed(() => {
  if (typeof response === 'string') return nameOf(response);
  if (Array.isArray(response)) return response.map(nameOf).join(', ');
  if (typeof response === 'object' && 'path' in response) return [response.path].flat().map(nameOf).join('\n');
  // It is another block's, and shown as it is rather than hidden
  return JSON.stringify(response);
});
</script>
