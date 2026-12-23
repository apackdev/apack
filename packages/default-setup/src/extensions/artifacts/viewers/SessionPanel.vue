<template>
  <div v-if="shown" class="flex min-w-0 max-w-2xl flex-col gap-6 text-fg">
    <header class="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <Segmented v-if="parts.length > 1" v-model="shownId" label="Agent" hide-label :options="options" />
      <h3 v-else class="min-w-0 truncate text-lg font-semibold">{{ nameOf(shown.agent.id) }}</h3>
      <Button v-if="shown.session?.terminal" size="sm" :icon="SquareTerminal" @click="openInTerminal(shown.session)">
        Open in a terminal
      </Button>
    </header>
    <AgentSession :key="`${threadId}:${shown.agent.id}`" :thread-id="threadId" :agent="shown.agent" :session="shown.session" />
  </div>
  <EmptyState v-else-if="problem" title="The session can't be shown" :text="problem" />
  <EmptyState v-else-if="agents.data && sessions.data" title="No agent has worked here yet" />
  <div v-else class="flex justify-center py-10"><Spinner label="Loading the session" class="text-fg-muted" /></div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { SquareTerminal } from 'lucide-vue-next';
import type { IdOf } from '@apackdev/sdk/define';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import Segmented from '@apackdev/ui/design/Segmented';
import Spinner from '@apackdev/ui/design/Spinner';
import { openSurface, useFeature } from '#generated/fe.ts';
import { useAgentName } from '#features/agents/agent-name.ts';
import type { SessionInfo } from '#features/agents/be/views.ts';
import AgentSession from './session/AgentSession.vue';

/**
 * A thread's session with its agent: what its next turn goes by, how full the conversation is, and what it took. One the
 * thread has yet to begin can be set up here before the first message
 */
const { threadId, agent } = defineProps<{
  threadId: IdOf;
  /** The agent the next message goes to, by its id. Without it the last the thread began to talk to is shown */
  agent?: string;
}>();

const agents = useFeature('agents').view.agents();
const sessions = useFeature('agents').view.sessions(() => ({ threadId }));
const nameOf = useAgentName();
const problem = computed(() => agents.error ?? sessions.error);

/** Those the thread has a session with, and the one it is to have next */
const parts = computed(() =>
  (agents.data ?? []).flatMap((info) => {
    const session = sessions.data?.find((one) => one.agent === info.id);
    return session || (sessions.data && info.id === agent) ? [{ agent: info, session }] : [];
  }),
);
const options = computed(() => parts.value.map((part) => ({ value: part.agent.id, label: nameOf(part.agent.id) })));

/** The one the person is looking at, once they looked at another than the thread's own */
const chosen = ref<string>();
watch([() => threadId, () => agent], () => (chosen.value = undefined));
const shownId = computed({
  get: () => shown.value?.agent.id,
  set: (id) => (chosen.value = id),
});
const shown = computed(() => {
  const wanted = chosen.value ?? agent ?? sessions.data?.at(-1)?.agent;
  return parts.value.find((part) => part.agent.id === wanted);
});

function openInTerminal({ terminal, cwd }: SessionInfo) {
  openSurface('code', { type: 'terminal.CREATE', target: 'tab', command: terminal, cwd });
}
</script>
