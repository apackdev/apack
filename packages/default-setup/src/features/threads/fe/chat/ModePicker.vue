<template>
  <ChoiceMenu of="Mode" :items="toModes" :of-new-threads="toModesOfNewThreads" :is-warning="now?.unasked" @open="emit('look')">
    {{ label }}
  </ChoiceMenu>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { notify } from '@apackdev/sdk/fe';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import { useFeature, useSettings } from '#generated/fe.ts';
import { useAgentName } from '#features/agents/agent-name.ts';
import type { Choice } from '#features/agents/be/agents.ts';
import type { Chosen } from '#features/agents/be/views.ts';
import ChoiceMenu from './ChoiceMenu.vue';

/** How the agent works that the next message goes to: what it does unasked, and whether it plans first */
const {
  chosen,
  without = {},
  isWorking,
} = defineProps<{
  /** Not known yet as the window opens */
  chosen?: Chosen;
  /** The modes that it can't work in there, by their ids, each with why */
  without?: Readonly<Record<string, string>>;
  isWorking: boolean;
}>();
const emit = defineEmits<{
  choose: [choice: Choice];
  /** Somebody looks at which there are */
  look: [];
}>();

const { view } = useFeature('agents');
const agents = view.agents();
const settings = useSettings('agents');
const nameOf = useAgentName();

const modes = computed(() => agents.data?.find(({ id }) => id === chosen?.agent)?.modes ?? []);
const now = computed(() => modes.value.find(({ id }) => id === chosen?.mode));
// Each of the settings that a mode is made of can be changed by itself, in the session's panel
const label = computed(() => now.value?.label ?? (modes.value.length > 0 ? 'Custom' : 'Mode'));

/** A row for each, of which the one called `current` is on */
const rowsOf = (current: string | undefined, take: (mode: string) => void): MenuItem[] =>
  modes.value.map((mode) => ({
    label: mode.label,
    description: without[mode.id] ?? `${mode.means.charAt(0).toUpperCase()}${mode.means.slice(1)}.`,
    checked: mode.id === current,
    disabled: chosen?.isModeHeld || mode.id in without,
    run: () => take(mode.id),
  }));

const toModes = computed((): MenuItem[] => {
  const rows = rowsOf(chosen?.mode, (mode) => emit('choose', { mode }));
  if (chosen?.isModeHeld) return [{ heading: 'Held by its goal' }, ...rows];
  return isWorking && !modes.value.every(({ atOnce }) => atOnce) ? [{ heading: 'From the next turn on' }, ...rows] : rows;
});

/** What a new thread with the agent starts as */
const ofNewThreads = view.chosen(() => chosen && { agent: chosen.agent });
const toModesOfNewThreads = computed(() =>
  rowsOf(ofNewThreads.data?.mode, (mode) => void settings.set({ path: ['agents', chosen!.agent, 'mode'], value: mode })),
);

defineExpose({
  /** Takes the mode after the one it is in. What does everything unasked is to be chosen for itself: it answers what is asked by then */
  takeNext() {
    if (!chosen) return;
    if (chosen.isModeHeld) {
      const title = `${nameOf(chosen.agent)} works on a goal`;
      return notify({
        kind: 'info',
        title,
        text: `Until it is done, it stays in “${label.value}”. Type “/goal pause” to choose its mode.`,
      });
    }
    const inTurn = modes.value.filter(({ id, unasked }) => !unasked && !(id in without));
    const next = inTurn[(inTurn.findIndex(({ id }) => id === chosen.mode) + 1) % inTurn.length];
    if (next && next.id !== chosen.mode) emit('choose', { mode: next.id });
  },
});
</script>
