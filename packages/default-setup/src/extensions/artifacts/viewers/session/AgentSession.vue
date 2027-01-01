<template>
  <div class="flex min-w-0 flex-col gap-8">
    <section v-if="session?.error" :aria-labelledby="`${id}-failed`">
      <h4 :id="`${id}-failed`" class="text-sm font-semibold text-danger">The last turn failed</h4>
      <TiptapEditor class="mt-1 text-sm leading-relaxed text-fg-muted" mode="viewer" variant="chat" :model-value="session.error" />
    </section>
    <SessionGoal :thread-id="threadId" :agent="agent.id" :goal="session?.goal" />
    <SessionSettings :thread-id="threadId" :agent="agent" :settings="session?.settings" :plan="session?.plan" :fixed="session?.fixed" />
    <SessionGrants
      v-if="session"
      :thread-id="threadId"
      :agent="agent.id"
      :allowed-tools="session.allowedTools"
      :add-dirs="session.addDirs"
    />
    <SessionDistrust v-if="session" :thread-id="threadId" :agent="agent.id" :repository="session.distrusts" />
    <section v-if="session?.window" :aria-labelledby="id">
      <h4 :id="id" class="text-sm font-semibold text-fg">Context window</h4>
      <ContextWindow class="mt-2 min-w-full" :window="session.window" :model="session.model" />
    </section>
    <SessionFacts v-if="session" :session="session" />
    <p v-if="!session?.ref" class="flex min-w-0 flex-wrap items-center gap-x-1 text-xs text-fg-subtle">
      <span>The session starts with your first message. If the agent isn't installed yet, run:</span>
      <span class="flex min-w-0 items-center gap-1">
        <code class="truncate font-mono text-fg-muted">{{ agent.install }}</code>
        <CopyButton :text="agent.install" label="Copy install command" />
      </span>
    </p>
  </div>
</template>

<script setup lang="ts">
import { useId } from 'vue';
import type { IdOf } from '@apackdev/sdk/define';
import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';
import CopyButton from '@apackdev/ui/design/CopyButton';
import ContextWindow from '#extensions/blocks/display/ContextWindow.vue';
import type { AgentInfo, SessionInfo } from '#features/agents/be/views.ts';
import SessionDistrust from './SessionDistrust.vue';
import SessionFacts from './SessionFacts.vue';
import SessionGoal from './SessionGoal.vue';
import SessionGrants from './SessionGrants.vue';
import SessionSettings from './SessionSettings.vue';

/** A thread's session with one agent, or what the first would be */
defineProps<{
  threadId: IdOf;
  agent: AgentInfo;
  session?: SessionInfo;
}>();

const id = useId();
</script>
