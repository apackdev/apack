<template>
  <div class="flex h-full min-h-0 flex-col">
    <template v-if="!inline">
      <ThreadsHeader />
      <ThreadTabs />
    </template>
    <EmptyState
      v-if="isEmpty"
      class="flex-1"
      title="No artifacts yet"
      text="What an agent makes in this thread is kept here, a plan or a document, beside its session."
      :icon="Shapes"
    />
    <div v-else class="flex min-h-0 flex-1" :class="inline && 'flex-col'">
      <ArtifactList
        v-if="artifacts"
        :artifacts="artifacts"
        :has-session="hasSession"
        :chosen="shown"
        :is-row="inline"
        @choose="(artifactId) => sendTabs({ type: 'SELECT_ARTIFACT', artifactId })"
        @show-session="sendTabs({ type: 'SHOW_SESSION' })"
      />
      <div class="min-h-0 min-w-0 flex-1 overflow-auto p-6">
        <SessionPanel v-if="active !== undefined && shown === SESSION" :thread-id="active" :agent="agent" />
        <template v-else-if="shown">
          <LoadState inset :of="artifact" what="the artifact" />
          <component :is="viewer" v-if="artifact.data" :artifact="artifact.data" />
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Shapes } from 'lucide-vue-next';
import type { IdOf } from '@apackdev/sdk/define';
import { getArtifactBinding, useArtifactDeclarations } from '@apackdev/sdk/fe';
import EmptyState from '@apackdev/ui/design/EmptyState';
import LoadState from '@apackdev/ui/design/LoadState';
import SessionPanel from '#extensions/artifacts/viewers/SessionPanel.vue';
import TextArtifact from '#extensions/artifacts/viewers/text-artifact.vue';
import { useFeature, useState } from '#generated/fe.ts';
import ThreadTabs from '../../components/ThreadTabs.vue';
import ThreadsHeader from '../components/ThreadsHeader.vue';
import { SESSION } from '../../state/tab-bar.ts';
import ArtifactList from './ArtifactList.vue';

/** What was made in the thread whose tab is up, and its session with its agent */
defineProps<{
  /** Beside the chat, which has its own header and tabs */
  inline?: boolean;
}>();

const { child } = useState('threads');
const { state: tabBar, send: sendTabs } = useState(() => child('tabBar'));
const { state: chat } = useState(() => child('activeChat'));

// A tab's id is its thread's
const active = computed(() => tabBar.value?.data.active as IdOf | undefined);
const artifacts = computed(() => (active.value === undefined ? [] : tabBar.value?.data.artifacts[active.value]));
const agents = useFeature('agents');
const newThread = agents.view.newThread();
const sessions = agents.view.sessions(() => (active.value === undefined ? null : { threadId: active.value }));
/** Whom the next message goes to. What it goes by can be set before the first one is sent */
const agent = computed(() => {
  const thread = chat.value?.data.currentThread;
  return thread && thread.id === active.value ? (thread.agent ?? newThread.data?.agent) : undefined;
});
// The panel says why they can't be read
const hasSession = computed(() => agent.value !== undefined || sessions.error !== undefined || (sessions.data ?? []).length > 0);
const isEmpty = computed(() => artifacts.value?.length === 0 && !hasSession.value && sessions.status !== 'loading');

/** What is looked at: the session by itself for as long as nothing else was made */
const shown = computed(() => {
  if (!artifacts.value) return undefined;
  const chosen = active.value === undefined ? undefined : tabBar.value?.data.chosen[active.value];
  if (chosen !== undefined && chosen !== SESSION) return chosen;
  return hasSession.value ? SESSION : artifacts.value[0]?.id;
});
const artifact = useFeature('threads').view.artifact(() => (shown.value && shown.value !== SESSION ? { id: shown.value } : null), {
  keepPrevious: true,
});

const declarations = useArtifactDeclarations();
const viewer = computed(() => {
  // Read, so that it is drawn anew once the pack that knows its type is there
  void declarations.value;
  return (artifact.data && getArtifactBinding(artifact.data.type)?.binding.fe?.component) || TextArtifact;
});
</script>
