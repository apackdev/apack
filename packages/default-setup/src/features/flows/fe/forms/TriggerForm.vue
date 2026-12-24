<template>
  <Segmented label="Trigger type" hide-label size="sm" :options="KINDS" :model-value="kind" @update:model-value="turnInto" />
  <template v-if="kind === 'event'">
    <Select
      searchable
      label="Event"
      placeholder="Choose an event…"
      :hint="eventOf(catalog, trigger.on)?.description"
      :options="events"
      :other="ofOnesOwn"
      :model-value="'event' in trigger.on ? trigger.on.event || undefined : undefined"
      @update:model-value="$event && change({ on: { event: $event } })"
    />
    <p v-if="carried.length > 0" class="text-xs text-fg-subtle">Every step can read the event's {{ carried.join(', ') }}.</p>
  </template>
  <ScheduleForm
    v-else-if="'schedule' in trigger.on"
    :cron="trigger.on.schedule"
    @change="change({ on: { schedule: $event } }, 'schedule')"
  />
  <p v-else class="text-sm text-fg-subtle">These steps run only when you or another flow runs them.</p>
  <Select
    v-if="kind !== 'hand'"
    label="If triggered again while running"
    :options="OVERLAPS"
    :model-value="trigger.overlap ?? 'queue'"
    @update:model-value="change({ overlap: $event === 'queue' ? undefined : $event })"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { FlowTrigger } from '@apackdev/sdk/define';
import Segmented from '@apackdev/ui/design/Segmented';
import Select, { type SelectItems, type SelectOption } from '@apackdev/ui/design/Select';
import { labelOf } from '#features/scripts/model/params.ts';
import { BY_HAND, eventOf } from '../../model/catalog.ts';
import { patchTrigger } from '../../model/edits.ts';
import { useEditor } from '../editor/use-editor.ts';
import ScheduleForm from './ScheduleForm.vue';

/** What starts the steps under it */
const props = defineProps<{ trigger: FlowTrigger }>();

const { document, catalog, edit } = useEditor();

const KINDS = [
  { value: 'event', label: 'Event' },
  { value: 'schedule', label: 'Schedule' },
  { value: 'hand', label: 'Manual' },
] as const;
type Kind = (typeof KINDS)[number]['value'];
const OVERLAPS: SelectItems<NonNullable<FlowTrigger['overlap']>> = [
  { value: 'queue', label: 'Wait until the run is done' },
  { value: 'skip', label: 'Skip' },
  { value: 'parallel', label: 'Run at the same time' },
];

const kind = computed((): Kind => {
  const { on } = props.trigger;
  return 'schedule' in on ? 'schedule' : on.event === BY_HAND ? 'hand' : 'event';
});
const change = (changes: Partial<Pick<FlowTrigger, 'on' | 'overlap'>>, of?: string) =>
  edit(patchTrigger(document.value, props.trigger.id, changes), of && `${props.trigger.id} ${of}`);

const ON: Record<Kind, FlowTrigger['on']> = { event: { event: '' }, schedule: { schedule: '0 9 * * *' }, hand: { event: BY_HAND } };
const turnInto = (next: Kind) => change({ on: ON[next], ...(next === 'hand' && { overlap: undefined }) });

const events = computed((): SelectItems<string> => {
  const { on } = props.trigger;
  const offered = catalog.value.events
    .filter(({ name }) => name !== BY_HAND)
    .map(({ name, label, description }) => ({ value: name, label, description }));
  const isOffered = !('event' in on) || on.event === '' || offered.some(({ value }) => value === on.event);
  return isOffered ? offered : [{ value: on.event, label: on.event, description: 'Custom event' }, ...offered];
});
/** What a script sends by a name of its own */
const ofOnesOwn = (words: string): SelectOption<string> | undefined =>
  /^[\w.-]+$/.test(words) ? { value: words, label: words, description: 'Custom event, sent by a script' } : undefined;

const carried = computed(() =>
  Object.entries(eventOf(catalog.value, props.trigger.on)?.payload.properties ?? {}).map(([name, schema]) =>
    labelOf(name, schema).toLowerCase(),
  ),
);
</script>
