<template>
  <div class="space-y-2 text-sm text-fg-muted">
    <p class="break-words rounded-lg bg-sunken px-3 py-2 font-mono text-xs text-fg">{{ request.folder }}</p>
    <template v-if="request.names.length > 0">
      <p>
        Its files name {{ formatCount(request.names.length, 'thing') }} that can run programs, or change how the agent works, without asking
        you:
      </p>
      <ul class="max-h-72 space-y-3 overflow-y-auto rounded-lg border border-line bg-surface p-3 text-xs">
        <li v-for="({ what, value, file, note }, index) in request.names" :key="index">
          <p class="flex flex-wrap justify-between gap-x-3">
            <span class="break-words text-fg">{{ what }}</span>
            <!-- On as many lines as it takes: which file it is stands at its end -->
            <Button
              variant="link"
              class="whitespace-normal break-all"
              @click="openSurface('code', { type: 'explorer.OPEN_FILE', path: file })"
              >{{ fromFolder(file) }}</Button
            >
          </p>
          <!-- All of it, however long: this is what is allowed or not -->
          <pre class="mt-1 max-h-60 overflow-auto whitespace-pre-wrap break-words font-mono">{{ value }}</pre>
          <p v-if="note" class="mt-1 text-fg-subtle">{{ note }}</p>
        </li>
      </ul>
    </template>
    <p v-if="request.gitUnseen && request.isInRepository">
      What Git would run here couldn't be read, so your answer doesn't count for Git. Code asks you about that once it can be read.
    </p>
    <p v-if="request.makesWorktree">
      The agent makes a new worktree of it first. What the files there {{ request.names.length > 0 ? 'name besides' : 'would run' }} can't
      be known before that.
    </p>
  </div>
</template>

<script setup lang="ts">
import Button from '@apackdev/ui/design/Button';
import { formatCount } from '@apackdev/ui/format';
import type { RepositoryRequest } from '#features/agents/be/types.ts';
import { openSurface } from '#generated/fe.ts';

/** What a repository would have an agent do by itself, for the person to say whether it may. It stays once they have */
const { request } = defineProps<{ request: RepositoryRequest }>();

/** Where a file is, from the folder that is shown above all of them */
const fromFolder = (file: string): string =>
  file.startsWith(request.folder) && /^[/\\]/.test(file.slice(request.folder.length)) ? file.slice(request.folder.length + 1) : file;
</script>
