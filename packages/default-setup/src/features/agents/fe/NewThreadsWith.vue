<template>
  <div role="group" :aria-labelledby="id" class="flex min-w-0 flex-col gap-2">
    <h5 :id="id" class="text-xs text-fg-subtle">New threads start with</h5>
    <div class="flex min-w-0 flex-wrap items-end gap-3">
      <Select
        class="w-60"
        label="Model"
        :options="models"
        :model-value="own.model"
        :hint="note"
        @update:model-value="(id) => emit('change', { model: id, ...droppedWith(modelOf(id ?? found.own), own) })"
      />
      <Select
        v-if="efforts.length > 0"
        class="w-40"
        label="Effort"
        :options="efforts"
        :model-value="own.effort"
        @update:model-value="(effort) => emit('change', { effort })"
      />
      <Select
        class="w-40"
        label="Mode"
        :options="agent.modes.map((mode) => ({ value: mode.id, label: mode.label }))"
        :model-value="now.data?.mode"
        @update:model-value="(mode) => emit('change', { mode })"
      />
      <!-- What is set can be switched off where it can't be had any more, too -->
      <Switch
        v-if="model?.fast || own.fast"
        class="pb-1.5"
        label="Fast mode"
        :model-value="isFast"
        :disabled="found.withoutFast !== undefined && !isFast"
        :hint="found.withoutFast ?? (model && (model.fast ?? noFastMode(model)))"
        @update:model-value="(fast) => emit('change', { fast })"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';
import Select from '@apackdev/ui/design/Select';
import Switch from '@apackdev/ui/design/Switch';
import { useFeature } from '#generated/fe.ts';
import { useAgentModels } from '../agent-models.ts';
import type { AgentInfo } from '../be/views.ts';
import { droppedWith, effortByItself, labelOfEffort, nameOfModel, noFastMode } from '../model-choice.ts';

/** What is chosen for new threads with an agent. A right click on what is chosen under a message sets it too */
export interface ForNewThreads {
  /** One of its modes, by its id */
  mode?: string;
  /** One of its models, by its id */
  model?: string;
  effort?: string;
  fast?: boolean;
}

const { agent, own } = defineProps<{ agent: AgentInfo; own: ForNewThreads }>();
/** `null` leaves something to the agent again */
const emit = defineEmits<{ change: [change: { [Name in keyof ForNewThreads]: ForNewThreads[Name] | null }] }>();

const id = useId();
/** What it starts with, whether that was chosen or not */
const now = useFeature('agents').view.chosen(() => ({ agent: agent.id }));
const { found, note, look } = useAgentModels(() => ({ agent: agent.id }), { asksAtOnce: true });
defineExpose({
  /** Asks the agent for its models, whose program may be another than the one that is being asked */
  lookAnew: () => look({ anew: true }),
});

const modelOf = (id: string | undefined) => found.value.models.find((each) => each.id === id);
const model = computed(() => modelOf(now.data?.model));
const isFast = computed(() => own.fast ?? now.data?.fast ?? false);

const models = computed(() => {
  const byItself = modelOf(found.value.own);
  const name = agent.name;
  return [
    { value: undefined, label: byItself ? `As set in ${name} (${nameOfModel(byItself)})` : `As set in ${name}` },
    ...found.value.models.map(({ id, label }) => ({ value: id, label })),
    // Its name was typed in a chat
    ...(own.model !== undefined && !modelOf(own.model) ? [{ value: own.model, label: own.model }] : []),
  ];
});
const efforts = computed(() => {
  if (!model.value || !now.data || model.value.efforts.length === 0) return [];
  const byItself = effortByItself(model.value, now.data);
  return [
    { value: undefined, label: byItself ? `Default (${labelOfEffort(byItself)})` : 'Default' },
    ...model.value.efforts.map((effort) => ({ value: effort, label: labelOfEffort(effort) })),
  ];
});
</script>
