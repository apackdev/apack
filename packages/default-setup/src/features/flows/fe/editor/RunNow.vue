<template>
  <Dialog v-model:open="isOpen" title="Run now" :description="description" action="Run" :action-disabled="!isReady" @submit="submit">
    <div class="flex flex-col gap-5">
      <Select
        v-if="document.triggers.length > 1"
        v-model="chosen"
        label="Trigger"
        :options="document.triggers.map(({ id }) => ({ value: id, label: nameOf(id) }))"
      />
      <SchemaForm v-if="isReady && asks" ref="form" v-model="event" :schema="schema" />
    </div>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue';
import type { FlowTrigger } from '@apackdev/sdk/define';
import SchemaForm, { type JsonSchema } from '@apackdev/ui/components/SchemaForm';
import Dialog from '@apackdev/ui/design/Dialog';
import Select from '@apackdev/ui/design/Select';
import { useFeature } from '#generated/fe.ts';
import { payloadOf } from '../../model/catalog.ts';
import { readsEvent } from '../../model/document.ts';
import { scheduledEvent } from '../../model/schedule.ts';
import { sampleOf } from '../../model/shapes.ts';
import { useEditor } from './use-editor.ts';

/** Asks what a flow is tried with, where that is more than one thing: which of its parts, and what happened */
const props = defineProps<{ flow: string }>();
const emit = defineEmits<{ run: [trigger: string, payload: unknown] }>();

const { document, catalog, nameOf } = useEditor();

const isOpen = ref(false);
const chosen = ref<string>();
const trigger = computed(() => document.value.triggers.find(({ id }) => id === chosen.value));
/** A schedule carries the time and nothing else, and what isn't read needn't be asked for */
const asksFor = ({ on, steps }: FlowTrigger) => 'event' in on && readsEvent({ steps });
const asks = computed(() => trigger.value !== undefined && asksFor(trigger.value));

const { view } = useFeature('flows');
const toTry = view.eventToTry(() => {
  const { id, on } = trigger.value ?? {};
  return isOpen.value && asks.value && id && on && 'event' in on ? { flow: props.flow, trigger: id, event: on.event } : undefined;
});

/** What the event carries. Where nobody says what that is, all of it is written as JSON */
const payload = computed(() => (trigger.value ? payloadOf(catalog.value, trigger.value.on) : {}));
const isKnown = computed(() => payload.value.properties !== undefined);
const schema = computed((): JsonSchema =>
  isKnown.value ? payload.value : { type: 'object', properties: { event: { title: 'Event data, as JSON' } } },
);
const description = computed(() => {
  if (!asks.value) return undefined;
  return `Runs the flow as if this had happened: ${nameOf(chosen.value!)}. ${toTry.data?.isReal ? 'The event data is from the last time.' : 'Enter the event data.'}`;
});

const event = ref<unknown>();
const isReady = computed(() => trigger.value !== undefined && (!asks.value || toTry.data !== undefined));
watch(
  () => (isOpen.value && asks.value ? toTry.data : undefined),
  (sample) => {
    if (sample === undefined) return;
    event.value = isKnown.value ? (sample?.payload ?? sampleOf(payload.value)) : { event: sample?.payload ?? {} };
  },
);

const form = useTemplateRef('form');
function submit() {
  if (form.value?.check() === false) return;
  isOpen.value = false;
  if (!asks.value) return run(trigger.value!);
  run(trigger.value!, isKnown.value ? event.value : (event.value as { event?: unknown } | undefined)?.event);
}
const run = ({ id, on }: FlowTrigger, carried?: unknown) =>
  emit('run', id, 'schedule' in on ? scheduledEvent(Date.now()) : (carried ?? {}));

defineExpose({
  /** Runs it, or asks first. It begins with `at`, the trigger that the chosen card is under */
  start(at: string | undefined) {
    const first = document.value.triggers.find(({ id }) => id === at) ?? document.value.triggers[0];
    if (!first) return;
    chosen.value = first.id;
    event.value = undefined;
    if (document.value.triggers.length > 1 || asksFor(first)) isOpen.value = true;
    else run(first);
  },
});
</script>
