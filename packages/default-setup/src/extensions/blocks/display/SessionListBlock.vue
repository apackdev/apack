<template>
  <div class="w-[560px] max-w-full overflow-hidden rounded-lg border border-line bg-surface">
    <p class="flex h-8 items-center justify-between border-b border-line px-3 text-xs">
      <span class="font-medium text-fg-muted">Sessions</span>
      <span class="tabular-nums text-fg-subtle">{{ sessions.length }}</span>
    </p>
    <ul class="max-h-96 overflow-y-auto p-1">
      <li v-for="{ ref: session, title, cwd, updatedAt } in sessions" :key="session" class="flex items-center gap-1">
        <Tooltip :text="title" repeats>
          <RowButton :aria-label="`Go on with ${title}`" :disabled="isGoingOn" @click="goOnWith(session)">
            <span class="text-fg">{{ title }}</span>
            <span class="flex min-w-0 gap-2 text-xs text-fg-subtle">
              <span class="shrink-0 font-mono">{{ session.slice(0, 8) }}</span>
              <PathText v-if="cwd" :path="cwd" />
            </span>
            <template v-if="updatedAt" #after>
              <span class="tabular-nums">{{ formatRelativeTime(updatedAt, now) }}</span>
            </template>
          </RowButton>
        </Tooltip>
        <CopyButton :text="session" :label="`Copy the id of ${title}`" />
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import type { IdOf } from '@apackdev/sdk/define';
import { notify } from '@apackdev/sdk/fe';
import { useNow } from '@apackdev/ui/composables/useNow';
import CopyButton from '@apackdev/ui/design/CopyButton';
import RowButton from '@apackdev/ui/design/RowButton';
import Tooltip from '@apackdev/ui/design/Tooltip';
import { formatRelativeTime } from '@apackdev/ui/format';
import type { SessionSummary } from '#features/agents/be/provider.ts';
import { ask } from '#generated/events.ts';
import PathText from './PathText.vue';

// The message it stands in makes no difference to it
defineOptions({ inheritAttrs: false });

/** An agent's sessions, each gone on with by a press. In a terminal its id does the same, so that can be copied */
const { agent, threadId } = defineProps<{
  /** Whose they are, by its id */
  agent: string;
  sessions: readonly SessionSummary[];
  /** The thread it is shown in, which goes on with one where nothing was said in it yet */
  threadId: IdOf;
}>();

const now = useNow();

const isGoingOn = ref(false);
async function goOnWith(session: string) {
  isGoingOn.value = true;
  const outcome = await ask('agents', 'slash', { threadId, agent, name: 'resume', text: session });
  isGoingOn.value = false;
  if (!outcome.ok) notify({ kind: 'error', title: 'It could not be gone on with', text: outcome.failure.message });
}
</script>
