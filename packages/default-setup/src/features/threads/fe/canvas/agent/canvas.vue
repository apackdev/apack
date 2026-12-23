<template>
  <div class="flex h-full min-h-0 flex-col">
    <template v-if="!inline">
      <ThreadsHeader />
      <ThreadTabs />
    </template>
    <EmptyState
      v-if="artifacts?.length === 0"
      class="flex-1"
      title="No artifacts yet"
      text="What an agent makes in this thread is kept here: a plan, a document, how its session goes."
      :icon="Shapes"
    />
    <div v-else class="flex min-h-0 flex-1" :class="inline && 'flex-col'">
      <ArtifactList
        v-if="artifacts"
        :artifacts="artifacts"
        :chosen="chosen"
        :is-row="inline"
        @choose="(artifactId) => sendTabs({ type: 'SELECT_ARTIFACT', artifactId })"
      />
      <div class="min-h-0 min-w-0 flex-1 overflow-auto p-6">
        <component :is="viewer" v-if="artifact.data" :artifact="artifact.data" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Shapes } from 'lucide-vue-next';
import { getArtifactBinding, useArtifactDeclarations } from '@apackdev/sdk/fe';
import EmptyState from '@apackdev/ui/design/EmptyState';
import TextArtifact from '#extensions/artifacts/viewers/text-artifact.vue';
import { useView } from '#generated/fe.ts';
import { useState } from '#generated/state-fe.ts';
import ThreadTabs from '../../components/ThreadTabs.vue';
import ThreadsHeader from '../components/ThreadsHeader.vue';
import ArtifactList from './ArtifactList.vue';

/** What was made in the thread whose tab is up */
defineProps<{
  /** Beside the chat, which has its own header and tabs */
  inline?: boolean;
}>();

const { child } = useState('threads');
const { state: tabBar, send: sendTabs } = useState(() => child('tabBar'));

const active = computed(() => tabBar.value?.data.active);
const artifacts = computed(() => (active.value === undefined ? [] : tabBar.value?.data.artifacts[active.value]));
const chosen = computed(() => (active.value === undefined ? undefined : tabBar.value?.data.chosen[active.value]));
const artifact = useView('threads', 'artifact', () => (chosen.value ? { id: chosen.value } : null), { keepPrevious: true });

const declarations = useArtifactDeclarations();
const viewer = computed(() => {
  // Read, so that it is drawn anew once the pack that knows its type is there
  void declarations.value;
  return (artifact.data && getArtifactBinding(artifact.data.type)?.binding.fe?.component) || TextArtifact;
});
</script>
