<template>
  <div class="w-[560px] max-w-full overflow-hidden rounded-lg border border-line bg-surface">
    <p class="flex h-8 items-center justify-between border-b border-line px-3 text-xs">
      <span class="font-medium text-fg-muted">Sessions</span>
      <span class="tabular-nums text-fg-subtle">{{ sessions.length }}</span>
    </p>
    <p v-if="sessions.length === 0" class="px-3 py-6 text-center text-sm text-fg-subtle">There are no sessions yet.</p>
    <ul v-else class="max-h-96 overflow-y-auto py-1">
      <li v-for="session in sessions" :key="session.id" class="group flex h-8 items-center gap-3 pl-3 pr-1 text-xs hover:bg-hover">
        <span class="shrink-0 font-mono text-fg-subtle">{{ session.id.slice(0, 8) }}</span>
        <span class="min-w-0 flex-1 truncate text-sm" :class="session.title === '(untitled)' ? 'text-fg-subtle' : 'text-fg'">{{
          session.title
        }}</span>
        <span v-if="session.size" class="shrink-0 tabular-nums text-fg-subtle">{{ formatSize(session.size) }}</span>
        <span class="w-14 shrink-0 text-right tabular-nums text-fg-subtle">{{ formatRelativeTime(session.modifiedAt) }}</span>
        <CopyButton :text="session.id" label="Copy the session's id" class="opacity-0 group-hover:opacity-100" />
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import CopyButton from '@apackdev/ui/design/CopyButton';
import { formatRelativeTime, formatSize } from '@apackdev/ui/format';

defineProps<{
  /** An id is what a session is taken up again by, so it is what is copied */
  sessions: { id: string; title: string; modifiedAt: string; size: number }[];
}>();
</script>
