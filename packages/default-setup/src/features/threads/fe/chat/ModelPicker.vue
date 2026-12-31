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
import { droppedWith, effortByItself, labelOfEffort, nameOfModel } from '#features/agents/model-choice.ts';
import ChoiceMenu from './ChoiceMenu.vue';

/** Which model answers the next message, how much that thinks first, and whether it is in its fast mode */
const { chosen, found, note, isWorking } = defineProps<{
  /** Not known yet as the window opens */
  chosen?: Chosen;
  /** What its agent has to choose from */
  found: FoundModels;
  /** What is to be said of that */
  note?: string;
  isWorking: boolean;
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
    ...(now && model ? rowsOfModel(model, now, take) : []),
  ];
}

function rowsOfModel(model: AgentModel, now: Chosen, take: (choice: Taken & { model?: undefined }) => void) {
  const { effort, isEffortChosen, fast } = now;
  const byItself = effortByItself(model, now);
  const rows: MenuItem[] = [];
  if (model.efforts.length > 0) {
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
  if (model.fast) {
    const { withoutFast } = found;
    rows.push({
      label: 'Fast mode',
      description: withoutFast ?? model.fast,
      checked: fast,
      disabled: withoutFast !== undefined,
      run: () => take({ fast: !fast }),
    });
  }
  return rows.length > 0 ? [{ separator: true as const }, ...rows] : [];
}

const toModels = computed((): MenuItem[] => [
  ...(note ? [{ heading: note }] : []),
  ...(isWorking ? [{ heading: 'From the next turn on' }] : []),
  ...rowsOf(chosen, chosen?.model, (choice) => emit('choose', choice)),
]);

/** What a new thread with the agent starts with, and what of that was chosen */
const ofNewThreads = useFeature('agents').view.chosen(() => chosen && { agent: chosen.agent });
const setForThem = computed(() => (chosen && settings.value.value?.agents[chosen.agent]) ?? {});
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
    ...rowsOf(ofNewThreads.data, model, setForNewThreads),
  ];
});

const menu = useTemplateRef('menu');
defineExpose({ open: () => menu.value?.open() });
</script>
