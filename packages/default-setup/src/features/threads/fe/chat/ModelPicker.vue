<template>
  <ChoiceMenu ref="menu" of="Model" :items="toModels" :of-new-threads="toModelsOfNewThreads" @open="emit('look')">
    {{ label }}
    <span v-if="chosen?.effort" class="text-fg-subtle">{{ labelOfEffort(chosen.effort) }}</span>
    <Zap v-if="chosen?.fast" :size="12" class="ml-1 inline" role="img" aria-label="Fast mode" />
  </ChoiceMenu>
</template>

<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { Zap } from 'lucide-vue-next';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import { useFeature, useSettings } from '#generated/fe.ts';
import { useAgentName } from '#features/agents/agent-name.ts';
import type { Choice } from '#features/agents/be/agents.ts';
import type { AgentModel, FoundModels } from '#features/agents/be/provider.ts';
import type { Chosen } from '#features/agents/be/views.ts';
import { droppedWith, effortByItself, labelOfEffort, nameOfModel, noFastMode } from '#features/agents/model-choice.ts';
import ChoiceMenu from './ChoiceMenu.vue';

/** Which model answers the next message, how much that thinks first, and whether it is in its fast mode */
const { chosen, found, note } = defineProps<{
  /** Not known yet as the window opens */
  chosen?: Chosen;
  /** What its agent has to choose from */
  found: FoundModels;
  /** What is to be said of that */
  note?: string;
}>();
const emit = defineEmits<{
  choose: [choice: Choice];
  /** Somebody looks at what there is */
  look: [];
}>();

const settings = useSettings('agents');
const nameOf = useAgentName();

const modelOf = (id: string | undefined) => found.models.find((model) => model.id === id);
const label = computed(() => {
  if (chosen?.model === undefined) return 'Default model';
  const model = modelOf(chosen.model);
  return model ? nameOfModel(model) : chosen.model;
});

/** What is chosen of a model, each of which `null` leaves to the agent again */
type Taken = Pick<Choice, 'effort' | 'fast'> & { model?: string | null };

/** A row for each model, of which `current` is on, and below them what can be chosen of the one that `now` says */
function rowsOf(now: Chosen | undefined, current: string | undefined, take: (choice: Taken & { model?: string }) => void): MenuItem[] {
  const model = modelOf(now?.model);
  return [
    ...found.models.map((each) => ({
      label: each.label,
      description: each.description,
      checked: each.id === current,
      run: () => take({ model: each.id, ...droppedWith(each, now ?? {}) }),
    })),
    // Its name was typed, or its settings have it
    ...(current !== undefined && !modelOf(current) ? [{ label: current, checked: true }] : []),
    ...(now ? rowsOfModel(model, now, take) : []),
  ];
}

/** What can be chosen of a model. Of one that the agent doesn't list, nobody knows what it has */
function rowsOfModel(model: AgentModel | undefined, now: Chosen, take: (choice: Taken & { model?: undefined }) => void) {
  const { effort, isEffortChosen, fast } = now;
  const rows: MenuItem[] = [];
  if (model && model.efforts.length > 0) {
    const byItself = effortByItself(model, now);
    const toDefault = { label: 'Default', description: byItself && labelOfEffort(byItself), checked: !isEffortChosen };
    rows.push({
      label: effort === undefined ? 'Effort' : `Effort: ${labelOfEffort(effort)}`,
      items: [
        { ...toDefault, run: () => take({ effort: null }) },
        ...model.efforts.map((each) => ({
          label: labelOfEffort(each),
          checked: isEffortChosen && each === effort,
          run: () => take({ effort: each }),
        })),
      ],
    });
  }
  // What is on can be switched off where it can't be had any more, too
  if (model?.fast || fast) {
    const { withoutFast } = found;
    rows.push({
      label: 'Fast mode',
      description: withoutFast ?? (model && (model.fast ?? noFastMode(model))),
      checked: fast,
      disabled: withoutFast !== undefined && !fast,
      run: () => take({ fast: !fast }),
    });
  }
  return rows.length > 0 ? [{ separator: true as const }, ...rows] : [];
}

const toModels = computed((): MenuItem[] => [
  ...(note ? [{ heading: note }] : []),
  ...(chosen?.isInTurn ? [{ heading: 'From the next turn on' }] : []),
  ...rowsOf(chosen, chosen?.model, (choice) => emit('choose', choice)),
]);

/** What was chosen for new threads with the agent, and what they start with. Fast mode is set for them also where their model has none */
const setForThem = computed(() => (chosen && settings.value.value?.agents[chosen.agent]) ?? {});
const startsThem = useFeature('agents').view.chosen(() => chosen && { agent: chosen.agent });
const ofNewThreads = computed(() => startsThem.data && { ...startsThem.data, fast: setForThem.value.fast ?? startsThem.data.fast });
function setForNewThreads(choice: Taken) {
  const kept = Object.entries({ ...setForThem.value, ...choice }).filter(([, value]) => value !== null);
  void settings.set({ path: ['agents', chosen!.agent], value: Object.fromEntries(kept) });
}
const toModelsOfNewThreads = computed((): MenuItem[] => {
  if (!chosen) return [];
  const { model } = setForThem.value;
  const asTheAgentHasIt = { label: `As set in ${nameOf(chosen.agent)}`, checked: model === undefined };
  return [
    ...(note ? [{ heading: note }] : []),
    { ...asTheAgentHasIt, run: () => setForNewThreads({ model: null, effort: null, fast: null }) },
    ...rowsOf(ofNewThreads.value, model, setForNewThreads),
  ];
});

const menu = useTemplateRef('menu');
defineExpose({ open: () => menu.value?.open() });
</script>
