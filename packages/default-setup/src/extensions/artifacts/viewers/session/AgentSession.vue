<template>
  <div class="flex min-w-0 flex-col gap-8">
    <p v-if="session?.error" class="whitespace-pre-wrap break-words text-sm text-danger">Its last turn failed: {{ session.error }}</p>
    <SessionGoal :thread-id="threadId" :agent="agent.id" :goal="session?.goal" />
    <SessionSettings :thread-id="threadId" :agent="agent" :settings="session?.settings" :plan="session?.plan" :fixed="session?.fixed" />
    <section v-if="session?.window" :aria-labelledby="id">
      <h4 :id="id" class="text-sm font-semibold text-fg">How full the conversation is</h4>
      <ContextWindow class="mt-2 min-w-full" :window="session.window" :model="session.model" />
    </section>
    <SessionFacts v-if="session" :session="session" />
    <p v-if="!session?.ref" class="flex min-w-0 flex-wrap items-center gap-x-1 text-xs text-fg-subtle">
      <span>It starts with your first message. If its program isn't installed yet:</span>
      <span class="flex min-w-0 items-center gap-1">
        <code class="truncate font-mono text-fg-muted">{{ agent.install }}</code>
        <CopyButton :text="agent.install" label="Copy the command that installs it" />
      </span>
    </p>
  </div>
</template>

<script setup lang="ts">
import { useId } from 'vue';
import type { IdOf } from '@apackdev/sdk/define';
import CopyButton from '@apackdev/ui/design/CopyButton';
import ContextWindow from '#extensions/blocks/display/ContextWindow.vue';
import type { AgentInfo, SessionInfo } from '#features/agents/be/views.ts';
import SessionFacts from './SessionFacts.vue';
import SessionGoal from './SessionGoal.vue';
import SessionSettings from './SessionSettings.vue';

/** A thread's session with one agent, or what the first would be */
defineProps<{
  threadId: IdOf;
  agent: AgentInfo;
  session?: SessionInfo;
}>();

const id = useId();
</script>
