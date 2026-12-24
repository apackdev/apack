<template>
  <section :aria-labelledby="id">
    <h4 :id="id" class="text-sm font-semibold text-fg">Session details</h4>
    <dl class="mt-2 grid grid-cols-[max-content_minmax(0,1fr)] items-center gap-x-4 gap-y-1 text-sm">
      <dt :class="NAME">Folder</dt>
      <dd :class="VALUE">
        <template v-if="session.cwd">
          <PathText :path="session.cwd" />
          <CopyButton :text="session.cwd" label="Copy folder path" />
        </template>
        <template v-else>Chosen when the session starts</template>
      </dd>
      <template v-if="session.worktreeOf">
        <dt :class="NAME">Worktree of</dt>
        <dd :class="VALUE"><PathText :path="session.worktreeOf" /></dd>
      </template>
      <template v-if="session.addDirs.length > 0">
        <dt :class="[NAME, 'self-start']">Other folders</dt>
        <dd class="min-w-0">
          <ul>
            <li v-for="folder in session.addDirs" :key="folder" :class="VALUE"><PathText :path="folder" /></li>
          </ul>
        </dd>
      </template>
      <template v-if="session.model">
        <dt :class="NAME">Last model used</dt>
        <dd :class="VALUE">
          <span class="truncate font-mono">{{ session.model }}</span>
        </dd>
      </template>
      <template v-if="session.ref">
        <dt :class="NAME">Session ID</dt>
        <dd :class="VALUE">
          <span class="truncate font-mono">{{ session.ref }}</span>
          <CopyButton :text="session.ref" label="Copy session ID" />
        </dd>
      </template>
      <template v-if="session.terminal">
        <dt :class="NAME">Terminal command</dt>
        <dd :class="VALUE">
          <span class="truncate font-mono">{{ session.terminal }}</span>
          <CopyButton :text="session.terminal" label="Copy command" />
        </dd>
      </template>
      <dt :class="NAME">Turns</dt>
      <dd :class="VALUE">{{ formatCount(session.turns) }}</dd>
      <template v-if="session.took > 0">
        <dt :class="NAME">Total time</dt>
        <dd :class="VALUE">{{ formatDuration(session.took) }}</dd>
      </template>
      <template v-if="session.usage.input + session.usage.output > 0">
        <dt :class="[NAME, 'self-start']">Tokens</dt>
        <dd :class="VALUE">{{ formatUsage(session.usage).join(', ') }}</dd>
      </template>
      <template v-if="session.usage.reasoning > 0">
        <dt :class="NAME">Thinking</dt>
        <dd :class="VALUE">{{ formatTokens(session.usage.reasoning) }} of the tokens written</dd>
      </template>
      <template v-if="session.cost !== undefined">
        <dt :class="NAME">Cost</dt>
        <dd :class="VALUE">{{ formatCost(session.cost) }}</dd>
      </template>
    </dl>
  </section>
</template>

<script setup lang="ts">
import { useId } from 'vue';
import CopyButton from '@apackdev/ui/design/CopyButton';
import { formatCount, formatDuration } from '@apackdev/ui/format';
import PathText from '#extensions/blocks/display/PathText.vue';
import type { SessionInfo } from '#features/agents/be/views.ts';
import { formatCost, formatTokens, formatUsage } from '#features/agents/words.ts';

/** Where a session works, what its agent calls it, and what its turns took */
defineProps<{ session: SessionInfo }>();

const id = useId();

const NAME = 'flex min-h-6 items-center text-fg-muted';
const VALUE = 'flex min-h-6 min-w-0 items-center gap-1 text-fg';
</script>
