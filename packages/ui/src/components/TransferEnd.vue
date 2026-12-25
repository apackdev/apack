<template>
  <!-- It is there before it has anything to say, so that a screen reader says what comes into it. Until then it takes no place -->
  <div role="status" class="min-w-0 text-xs">
    <div v-if="result" class="mt-3 flex min-w-0 flex-col gap-1 rounded-md border border-line p-3">
      <div class="flex min-w-0 items-start gap-3">
        <p class="flex min-w-0 flex-1 items-start gap-1.5 font-medium" :class="'failed' in result ? 'text-danger' : 'text-success'">
          <component :is="'failed' in result ? CircleAlert : CircleCheck" :size="14" class="mt-px shrink-0" aria-hidden="true" />
          {{ 'failed' in result ? failed : result.done }}
        </p>
        <p v-if="at" class="shrink-0 text-fg-subtle">{{ formatDateTime(at) }}</p>
      </div>
      <p v-if="'failed' in result" class="whitespace-pre-line break-words text-fg-muted">{{ result.failed }}</p>
      <template v-else>
        <p v-for="detail in result.details" :key="detail" class="break-words text-fg-muted">{{ detail }}</p>
        <p v-if="result.path" class="flex min-w-0 items-center gap-2 text-fg-muted">
          <span class="min-w-0 truncate font-mono" :title="result.path">{{ result.path }}</span>
          <Button v-if="showInFolder" class="shrink-0" size="sm" variant="ghost" @click="showInFolder(result.path)">Show in folder</Button>
        </p>
        <ul v-if="result.problems?.length" class="list-disc pl-4 text-warning">
          <li v-for="(problem, index) in result.problems" :key="index" class="break-words">{{ problem }}</li>
        </ul>
      </template>
    </div>
  </div>
</template>

<script lang="ts">
/** How a transfer ended: what is done, in one line, or why it isn't */
export type TransferResult =
  | {
      done: string;
      /** More of what is done, a line each: `Prompts: 3 added, 1 replaced` */
      details?: readonly string[];
      /** The file or the folder that was written */
      path?: string;
      /** What stayed behind while the rest went through */
      problems?: readonly string[];
    }
  | { failed: string };
</script>

<script setup lang="ts">
import { CircleAlert, CircleCheck } from 'lucide-vue-next';
import Button from '../design/Button.vue';
import { formatDateTime } from '../format.ts';

/** How something that was brought in or written out ended, said under what started it */
defineProps<{
  /** Nothing until it has ended */
  result: TransferResult | undefined;
  /** What to say of one that failed, over the reason: `Import failed`. One whose failures are said elsewhere has no such words */
  failed?: string;
  /** When it ended, for one that may be read much later */
  at?: number;
}>();

const showInFolder = window.electronAPI?.shell.showItemInFolder;
</script>
