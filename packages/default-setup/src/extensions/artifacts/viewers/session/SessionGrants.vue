<template>
  <section v-if="wasShown" :aria-labelledby="id">
    <h4 :id="id" class="text-sm font-semibold text-fg">Allowed in this thread</h4>
    <p class="mt-0.5 text-xs text-fg-subtle">The agent uses these without asking. If you remove one, it asks again from its next turn.</p>
    <NamesToRemove class="mt-2" label="Allowed in this thread" :names="grants" @remove="revoke" />
  </section>
</template>

<script setup lang="ts">
import { computed, ref, useId, watchEffect } from 'vue';
import type { IdOf } from '@apackdev/sdk/define';
import { notify } from '@apackdev/sdk/fe';
import NamesToRemove from '@apackdev/ui/design/NamesToRemove';
import { useFeature } from '#generated/fe.ts';
import type { Grants } from '#features/agents/be/types.ts';

/** What an agent was allowed for the rest of a thread, on being asked or by `/add-dir`: its rules, and folders beside its own */
const { threadId, agent, allowedTools, addDirs } = defineProps<
  {
    threadId: IdOf;
    /** The agent, by its id */
    agent: string;
  } & Grants
>();

const id = useId();
const { run } = useFeature('agents');
const grants = computed(() => [...allowedTools, ...addDirs]);

/** Kept once there was something, for the keyboard to have a place to be once the last is removed */
const wasShown = ref(false);
watchEffect(() => (wasShown.value ||= grants.value.length > 0));

async function revoke(grant: string) {
  const revoked = await run.revoke({ threadId, agent, grant });
  if (!revoked.ok) notify({ kind: 'error', title: "Couldn't remove what was allowed", text: revoked.failure.message });
}
</script>
