<template>
  <section v-if="wasShown" :aria-labelledby="id">
    <h4 :id="id" class="text-sm font-semibold text-fg">Not trusted in this thread</h4>
    <p class="mt-0.5 text-xs text-fg-subtle">
      The agent works without what this repository's files would have it run. If you remove the repository here, the agent asks about it
      again.
    </p>
    <NamesToRemove class="mt-2" label="Not trusted in this thread" :names="names" @remove="forget" />
  </section>
</template>

<script setup lang="ts">
import { computed, ref, useId, watchEffect } from 'vue';
import type { IdOf } from '@apackdev/sdk/define';
import { notify } from '@apackdev/sdk/fe';
import NamesToRemove from '@apackdev/ui/design/NamesToRemove';
import { useFeature } from '#generated/fe.ts';

/** The repository that an agent was told not to trust for the rest of a thread, as it asked about it */
const { threadId, agent, repository } = defineProps<{
  threadId: IdOf;
  /** The agent, by its id */
  agent: string;
  /** By where its git state lives, as the settings name those that are trusted */
  repository?: string;
}>();

const id = useId();
const { run } = useFeature('agents');
const names = computed(() => (repository === undefined ? [] : [repository]));

/** Kept once there was one, for the keyboard to have a place to be once it is removed */
const wasShown = ref(false);
watchEffect(() => (wasShown.value ||= names.value.length > 0));

async function forget() {
  const forgotten = await run.forgetDistrust({ threadId, agent });
  if (!forgotten.ok) notify({ kind: 'error', title: "Couldn't have the agent ask again", text: forgotten.failure.message });
}
</script>
