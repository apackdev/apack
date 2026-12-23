<template>
  <Segmented label="What starts it" hide-label size="sm" :options="KINDS" :model-value="kind" @update:model-value="turnInto" />
  <template v-if="kind === 'event'">
    <Select
      searchable
      label="Event"
      placeholder="Choose what happens…"
      :hint="eventOf(catalog, trigger.on)?.description"
      :options="events"
      :other="ofOnesOwn"
      :model-value="'event' in trigger.on ? trigger.on.event || undefined : undefined"
      @update:model-value="$event && change({ on: { event: $event } })"
    />
    <p v-if="carried.length > 0" class="text-xs text-fg-subtle">It carries {{ carried.join(', ') }}, which each step can read.</p>
  </template>
  <ScheduleForm
    v-else-if="'schedule' in trigger.on"
    :cron="trigger.on.schedule"
    @change="change({ on: { schedule: $event } }, 'schedule')"
  />
  <p v-else class="text-sm text-fg-subtle">Nothing starts these steps by themselves. You run them, or another flow does.</p>
  <Select
    v-if="kind !== 'hand'"
    label="When it comes again before the steps are done"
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
  { value: 'event', label: 'Something happens' },
  { value: 'schedule', label: 'A schedule' },
  { value: 'hand', label: 'By hand' },
] as const;
type Kind = (typeof KINDS)[number]['value'];
const OVERLAPS: SelectItems<NonNullable<FlowTrigger['overlap']>> = [
  { value: 'queue', label: 'It waits for its turn' },
  { value: 'skip', label: 'It is let go' },
  { value: 'parallel', label: 'Both go on at once' },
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
  return isOffered ? offered : [{ value: on.event, label: on.event, description: 'An event of your own' }, ...offered];
});
/** What a script sends by a name of its own */
const ofOnesOwn = (words: string): SelectOption<string> | undefined =>
  /^[\w.-]+$/.test(words) ? { value: words, label: words, description: 'An event of your own, which a script sends' } : undefined;

const carried = computed(() =>
  Object.entries(eventOf(catalog.value, props.trigger.on)?.payload.properties ?? {}).map(([name, schema]) =>
    labelOf(name, schema).toLowerCase(),
  ),
);
</script>
