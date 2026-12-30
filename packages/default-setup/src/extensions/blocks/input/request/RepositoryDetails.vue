<template>
  <div class="space-y-2 text-sm text-fg-muted">
    <p class="break-words rounded-lg bg-sunken px-3 py-2 font-mono text-xs text-fg">{{ request.folder }}</p>
    <template v-if="request.names.length > 0">
      <p>Its files run programs, or change how the agent works, without asking you:</p>
      <ul class="max-h-72 space-y-3 overflow-y-auto rounded-lg border border-line bg-surface p-3 text-xs">
        <li v-for="({ what, value, file }, index) in request.names" :key="index">
          <p class="flex flex-wrap justify-between gap-x-3">
            <span class="break-words text-fg">{{ what }}</span>
            <span class="break-all text-fg-subtle">{{ file }}</span>
          </p>
          <pre class="mt-1 whitespace-pre-wrap break-words font-mono">{{ value }}</pre>
        </li>
      </ul>
    </template>
    <p v-if="request.makesWorktree">
      The agent makes a new worktree of it first. What the files there {{ request.names.length > 0 ? 'name besides' : 'would run' }} can't
      be known before that.
    </p>
  </div>
</template>

<script setup lang="ts">
import type { RepositoryRequest } from '#features/agents/be/types.ts';

/** What a repository would have an agent do by itself, for the person to say whether it may. It stays once they have */
defineProps<{ request: RepositoryRequest }>();
</script>
