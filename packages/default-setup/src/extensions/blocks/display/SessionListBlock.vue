<template>
  <div class="w-[560px] max-w-full overflow-hidden rounded-lg border border-line bg-surface">
    <p class="flex h-8 items-center justify-between border-b border-line px-3 text-xs">
      <span class="font-medium text-fg-muted">Sessions</span>
      <span class="tabular-nums text-fg-subtle">{{ sessions.length }}</span>
    </p>
    <ul class="max-h-96 overflow-y-auto py-1">
      <li
        v-for="{ ref, title, cwd, updatedAt } in sessions"
        :key="ref"
        class="group flex min-h-8 items-center gap-3 py-1 pl-3 pr-1 text-xs hover:bg-hover"
      >
        <div class="min-w-0 flex-1">
          <Tooltip :text="title" repeats>
            <p class="truncate text-sm text-fg">{{ title }}</p>
          </Tooltip>
          <p class="flex min-w-0 gap-2 text-fg-subtle">
            <span class="shrink-0 font-mono">{{ ref.slice(0, 8) }}</span>
            <PathText v-if="cwd" :path="cwd" />
          </p>
        </div>
        <span class="shrink-0 tabular-nums text-fg-subtle">{{ formatRelativeTime(updatedAt, now) }}</span>
        <CopyButton :text="ref" :label="`Copy the id of ${title}`" class="opacity-0 focus-visible:opacity-100 group-hover:opacity-100" />
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { useNow } from '@apackdev/ui/composables/useNow';
import CopyButton from '@apackdev/ui/design/CopyButton';
import Tooltip from '@apackdev/ui/design/Tooltip';
import { formatRelativeTime } from '@apackdev/ui/format';
import type { SessionSummary } from '#features/agents/be/provider.ts';
import PathText from './PathText.vue';

/** An agent's sessions. The id of one is what a session is taken up again by, so it is what is copied */
defineProps<{ sessions: readonly SessionSummary[] }>();

const now = useNow();
</script>
