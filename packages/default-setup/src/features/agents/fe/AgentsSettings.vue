<template>
  <div>
    <LoadState inset :of="[agents, inNewThreads]" what="the agents" />
    <div v-if="agents.data && inNewThreads.data" class="divide-y divide-line">
      <AgentRow
        v-for="agent in agents.data"
        :key="agent.id"
        class="py-5 first:pt-0"
        :agent="agent"
        :is-only="on.length === 1 && on[0] === agent.id"
      />
      <ActionRow class="py-5" label="Agent for new threads" help="The agent that new threads start with.">
        <Select
          label="Agent for new threads"
          hide-label
          :options="choices(newThreads ? 'Last used' : `Last used (${ofNewThreads})`)"
          :model-value="newThreads"
          @update:model-value="(id) => (id ? settings.set({ path: ['defaultAgent'], value: id }) : settings.reset(['defaultAgent']))"
        />
      </ActionRow>
      <ActionRow class="pt-5" label="Agent for short answers" help="Writes commit messages, database queries and recaps.">
        <Select
          label="Agent for short answers"
          hide-label
          :options="choices(`Same as new threads (${ofNewThreads})`)"
          :model-value="ifOn(settings.value.value?.oneOffAgent)"
          @update:model-value="(id) => (id ? settings.set({ path: ['oneOffAgent'], value: id }) : settings.reset(['oneOffAgent']))"
        />
      </ActionRow>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import ActionRow from '@apackdev/ui/design/ActionRow';
import LoadState from '@apackdev/ui/design/LoadState';
import Select from '@apackdev/ui/design/Select';
import { useFeature, useSettings } from '#generated/fe.ts';
import { useAgentName } from '../agent-name.ts';
import AgentRow from './AgentRow.vue';

/** The agents there are, and which of them is meant where nobody says */
const { view } = useFeature('agents');
const agents = view.agents();
const inNewThreads = view.chosen({});
const settings = useSettings('agents');
const nameOf = useAgentName();

/** The agents that can be chosen, by their ids */
const on = computed(() => (agents.data ?? []).map(({ id }) => id).filter((id) => !settings.value.value?.agents[id]?.off));

const choices = (unset: string) => [{ value: undefined, label: unset }, ...on.value.map((id) => ({ value: id, label: nameOf(id) }))];
/** One that was turned off since it was chosen is taken for nothing, and what is said of no choice is what holds */
const ifOn = (chosen: string | undefined) => on.value.find((id) => id === chosen);
const newThreads = computed(() => ifOn(settings.value.value?.defaultAgent));
/** The name of the one a new thread talks to as it is now */
const ofNewThreads = computed(() => inNewThreads.data && nameOf(inNewThreads.data.agent));
</script>
