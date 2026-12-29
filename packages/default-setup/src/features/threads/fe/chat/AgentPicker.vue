<template>
  <div
    role="group"
    aria-label="Agent and mode"
    style="anchor-name: --agent-and-mode"
    class="inline-flex min-w-0 overflow-hidden rounded-lg border border-line"
  >
    <Menu :items="toAgents">
      <ContextMenu :items="toAgentsOfNewChats" label="Agent for new threads">
        <Button variant="ghost" class="min-w-0 !rounded-none">
          <span class="truncate">{{ agent === undefined ? 'Agent' : nameOf(agent) }}</span>
          <ChevronDown :size="14" class="shrink-0" aria-hidden="true" />
        </Button>
      </ContextMenu>
    </Menu>
    <Menu v-if="phases" :items="toPhases">
      <ContextMenu :items="toPhasesOfNewChats" label="Mode for new threads">
        <Button
          variant="ghost"
          class="min-w-0 !rounded-none border-l border-line"
          :style="{ backgroundColor: `color-mix(in srgb, ${phase.color} 20%, transparent)` }"
        >
          <span class="truncate">{{ phase.label }}</span>
          <ChevronDown :size="14" class="shrink-0" aria-hidden="true" />
        </Button>
      </ContextMenu>
    </Menu>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ChevronDown } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import ContextMenu from '@apackdev/ui/design/ContextMenu';
import { dotOf } from '@apackdev/ui/design/dot-of';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';
import { useFeature, useSettings } from '#generated/fe.ts';
import { useAgentName } from '#features/agents/agent-name.ts';
import type { Where } from '#features/agents/be/agents.ts';

/** Which agent the next message goes to, and whether it is to plan first. A right click says what new chats start with */
const props = defineProps<{
  /** The agent, by its id */
  agent: string | undefined;
  plan: boolean;
}>();
const emit = defineEmits<{ choose: [choice: Pick<Where, 'agent' | 'plan'>] }>();

const agents = useFeature('agents').view.agents();
const settings = useSettings('agents');
const nameOf = useAgentName();

const phases = computed(() => settings.value.value?.phases);
const phase = computed(() => (props.plan ? phases.value!.plan : phases.value!.edit));

/** The agents the user has not turned off, by their ids */
const ids = computed(() => (agents.data ?? []).map(({ id }) => id).filter((id) => !settings.value.value?.agents[id]?.off));

const toAgents = computed((): MenuItem[] =>
  ids.value.map((id) => ({ label: nameOf(id), checked: id === props.agent, run: () => emit('choose', { agent: id }) })),
);
const toAgentsOfNewChats = computed((): MenuItem[] => {
  // One that was turned off since is not taken
  const chosen = ids.value.find((id) => id === settings.value.value?.defaultAgent);
  return [
    { heading: 'Agent for new threads' },
    { label: 'Last used', checked: !chosen, run: () => void settings.reset(['defaultAgent']) },
    ...ids.value.map((id) => ({
      label: nameOf(id),
      checked: id === chosen,
      run: () => void settings.set({ path: ['defaultAgent'], value: id }),
    })),
  ];
});

/** The two phases, of which `isOn` says whether it is the one, and `take` takes it */
const phaseRows = (isOn: (plan: boolean) => boolean, take: (plan: boolean) => void): MenuItem[] =>
  [true, false].map((plan) => {
    const { label, color } = plan ? phases.value!.plan : phases.value!.edit;
    return { label, icon: dotOf(color), checked: isOn(plan), run: () => take(plan) };
  });
const toPhases = computed(() =>
  phaseRows(
    (plan) => plan === props.plan,
    (plan) => emit('choose', { plan }),
  ),
);
const toPhasesOfNewChats = computed((): MenuItem[] => [
  { heading: 'Mode for new threads' },
  ...phaseRows(
    (plan) => plan === settings.value.value?.plansFirst,
    (plan) => void settings.set({ path: ['plansFirst'], value: plan }),
  ),
]);

defineExpose({
  /** Takes the agent after the one it is */
  takeNext() {
    const next = ids.value[(ids.value.indexOf(props.agent ?? '') + 1) % ids.value.length];
    if (next !== undefined && next !== props.agent) emit('choose', { agent: next });
  },
});
</script>
