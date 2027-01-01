<template>
  <ChoiceMenu of="Agent" :items="toAgents" :of-new-threads="toAgentsOfNewThreads">
    {{ agent === undefined ? 'Agent' : nameOf(agent) }}
  </ChoiceMenu>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import { useFeature, useSettings } from '#generated/fe.ts';
import { useAgentName } from '#features/agents/agent-name.ts';
import type { Choice } from '#features/agents/be/agents.ts';
import ChoiceMenu from './ChoiceMenu.vue';

/** Which agent the next message goes to, by its id */
const props = defineProps<{ agent?: string }>();
const emit = defineEmits<{ choose: [choice: Choice] }>();

const agents = useFeature('agents').view.agents();
const settings = useSettings('agents');
const nameOf = useAgentName();

/** The agents the user has not turned off, by their ids */
const ids = computed(() => (agents.data ?? []).map(({ id }) => id).filter((id) => !settings.value.value?.agents[id]?.off));

const toAgents = computed((): MenuItem[] =>
  ids.value.map((id) => ({ label: nameOf(id), checked: id === props.agent, run: () => emit('choose', { agent: id }) })),
);
const toAgentsOfNewThreads = computed((): MenuItem[] => {
  // One that was turned off since is not taken
  const chosen = ids.value.find((id) => id === settings.value.value?.defaultAgent);
  return [
    { label: 'Last used', checked: !chosen, run: () => void settings.reset(['defaultAgent']) },
    ...ids.value.map((id) => ({
      label: nameOf(id),
      checked: id === chosen,
      run: () => void settings.set({ path: ['defaultAgent'], value: id }),
    })),
  ];
});

defineExpose({
  /** Takes the agent after the one it is */
  takeNext() {
    const next = ids.value[(ids.value.indexOf(props.agent ?? '') + 1) % ids.value.length];
    if (next !== undefined && next !== props.agent) emit('choose', { agent: next });
  },
});
</script>
