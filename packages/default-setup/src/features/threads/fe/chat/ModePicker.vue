<template>
  <ChoiceMenu ref="menu" of="Mode" :items="toModes" :of-new-threads="toModesOfNewThreads" :is-warning="now?.unasked" @open="emit('look')">
    {{ label }}
  </ChoiceMenu>
</template>

<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import type { MenuAction, MenuItem } from '@apackdev/ui/design/Menu';
import { useFeature, useSettings } from '#generated/fe.ts';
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

const modes = computed(() => agents.data?.find(({ id }) => id === chosen?.agent)?.modes ?? []);
const now = computed(() => modes.value.find(({ id }) => id === chosen?.mode));
// Each of the settings that a mode is made of can be changed by itself, in the session's panel
const label = computed(() => now.value?.label ?? (modes.value.length > 0 ? 'Custom' : 'Mode'));

/** A row for each, of which the one called `current` is on */
const rowsOf = (current: string | undefined, take: (mode: string) => void): MenuAction[] =>
  modes.value.map((mode) => ({
    label: mode.label,
    description: without[mode.id] ?? `${mode.means.charAt(0).toUpperCase()}${mode.means.slice(1)}.`,
    checked: mode.id === current,
    disabled: mode.id in without,
    run: () => take(mode.id),
  }));

const toModes = computed((): MenuItem[] => {
  const rows = rowsOf(chosen?.mode, (mode) => emit('choose', { mode }));
  if (chosen?.isModeHeld) return [{ heading: 'Held by its goal' }, ...rows.map((row) => ({ ...row, disabled: true }))];
  return isWorking && !modes.value.every(({ atOnce }) => atOnce) ? [{ heading: 'In full from the next turn on' }, ...rows] : rows;
});

/** What a new thread with the agent starts as */
const ofNewThreads = view.chosen(() => chosen && { agent: chosen.agent });
const toModesOfNewThreads = computed(() =>
  rowsOf(ofNewThreads.data?.mode, (mode) => void settings.set({ path: ['agents', chosen!.agent, 'mode'], value: mode })),
);

const menu = useTemplateRef('menu');
defineExpose({ open: () => menu.value?.open() });
</script>
