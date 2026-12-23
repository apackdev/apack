<template>
  <Select
    searchable
    label="Flow"
    placeholder="Choose a flow…"
    :hint="flow?.description"
    :options="catalog.flows.map(({ id, label, description }) => ({ value: id, label, description }))"
    :model-value="step.flow"
    @update:model-value="patch(step.id, { flow: $event, trigger: undefined })"
  />
  <Button v-if="flow" size="sm" variant="ghost" :icon="FlowIcon" class="self-start" @click="place.go('Flow', { id: flow.id })"
    >Open it</Button
  >
  <Select
    v-if="flow && flow.triggers.length > 1"
    label="Which of its parts"
    :options="flow.triggers.map(({ id, on }) => ({ value: id, label: triggerInWords(catalog, on) }))"
    :model-value="step.trigger ?? flow.triggers[0]?.id"
    @update:model-value="patch(step.id, { trigger: $event })"
  />
  <Segmented
    v-if="flow"
    label="What it reads as the event"
    size="sm"
    :options="EVENTS"
    :model-value="step.event === undefined ? 'own' : 'other'"
    @update:model-value="patch(step.id, { event: $event === 'own' ? undefined : {} })"
  />
  <template v-if="flow && step.event !== undefined">
    <template v-if="isPlainObject(step.event) && carried">
      <ValueField
        v-for="[name, schema] in Object.entries(carried)"
        :key="name"
        :name="name"
        :schema="schema"
        :value="step.event[name]"
        @change="write(name, $event)"
      />
    </template>
    <ValueField
      v-else
      name="event"
      :schema="{ title: 'The event' }"
      :value="step.event"
      @change="patch(step.id, { event: $event ?? {} }, 'event')"
    />
  </template>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { RunFlowStep } from '@apackdev/sdk/define';
import { usePlace } from '@apackdev/sdk/fe';
import { isPlainObject } from '@apackdev/sdk/utils/pure';
import Button from '@apackdev/ui/design/Button';
import Segmented from '@apackdev/ui/design/Segmented';
import Select from '@apackdev/ui/design/Select';
import { payloadOf, triggerInWords } from '../../model/catalog.ts';
import { useEditor } from '../editor/use-editor.ts';
import { FlowIcon } from '../icons.ts';
import ValueField from './ValueField.vue';

/** Which flow a step runs, and what that reads as what happened */
const props = defineProps<{ step: RunFlowStep }>();

const { catalog, patch } = useEditor();
const place = usePlace<{ Flow: { id: string } }>();

const EVENTS = [
  { value: 'own', label: "This run's own" },
  { value: 'other', label: 'Something else' },
] as const;

const flow = computed(() => catalog.value.flows.find(({ id }) => id === props.step.flow));
/** What the event it is written for carries, where that is known */
const carried = computed(() => {
  const trigger = flow.value?.triggers.find(({ id }) => id === props.step.trigger) ?? flow.value?.triggers[0];
  return trigger && payloadOf(catalog.value, trigger.on).properties;
});

function write(name: string, value: unknown) {
  const event = Object.entries({ ...(props.step.event as object), [name]: value }).filter(([, each]) => each !== undefined);
  patch(props.step.id, { event: Object.fromEntries(event) }, `event ${name}`);
}
</script>
