<template>
  <div class="flex flex-wrap items-end gap-2">
    <Select class="min-w-32 flex-1" label="Every" :options="EVERY" :model-value="schedule.every" @update:model-value="choose" />
    <Select
      v-if="schedule.every === 'seconds' || schedule.every === 'minutes'"
      class="w-24"
      label="How many"
      :options="countsFrom(schedule.count)"
      :model-value="schedule.count"
      @update:model-value="write({ count: $event })"
    />
    <NumberField
      v-if="schedule.every === 'month'"
      class="w-20"
      label="On day"
      :min="1"
      :max="31"
      :model-value="schedule.day"
      @update:model-value="write({ day: $event })"
    />
    <NumberField
      v-if="'hour' in schedule"
      class="w-20"
      label="Hour"
      :min="0"
      :max="23"
      :model-value="schedule.hour"
      @update:model-value="write({ hour: $event })"
    />
    <NumberField
      v-if="'minute' in schedule"
      class="w-20"
      label="Minute"
      :min="0"
      :max="59"
      :model-value="schedule.minute"
      @update:model-value="write({ minute: $event })"
    />
  </div>
  <fieldset v-if="schedule.every === 'day'" class="m-0 flex min-w-0 flex-wrap gap-x-3 gap-y-1.5 border-0 p-0">
    <legend class="mb-1 p-0 text-sm font-medium text-fg">Only on</legend>
    <Checkbox
      v-for="{ day, name } in WEEK"
      :key="day"
      :label="name"
      :model-value="schedule.days.includes(day)"
      @update:model-value="toggle(day, $event)"
    />
  </fieldset>
  <TextField
    v-if="schedule.every === 'custom'"
    label="As a cron expression"
    hint="Minute, hour, day of the month, month and day of the week. Six parts begin with the second"
    :model-value="cron"
    @update:model-value="emit('change', $event)"
  />
  <p class="text-xs text-fg-subtle">{{ scheduleInWords(cron) }}<template v-if="next">, next {{ formatDateTime(next, now) }}</template></p>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Checkbox from '@apackdev/ui/design/Checkbox';
import NumberField from '@apackdev/ui/design/NumberField';
import Select from '@apackdev/ui/design/Select';
import TextField from '@apackdev/ui/design/TextField';
import { formatDateTime } from '@apackdev/ui/format';
import { cronOf, nextRun, scheduleInWords, scheduleOf, WEEK, type Schedule } from '../../model/schedule.ts';
import { useNow } from '@apackdev/ui/composables/useNow';

/** When a schedule comes, as a person says it. What the choices can't say is a cron expression */
const props = defineProps<{ cron: string }>();
const emit = defineEmits<{ change: [cron: string] }>();

const EVERY = [
  { value: 'day', label: 'Day' },
  { value: 'hour', label: 'Hour' },
  { value: 'minutes', label: 'Minutes' },
  { value: 'seconds', label: 'Seconds' },
  { value: 'month', label: 'Month' },
  { value: 'custom', label: 'Something else' },
] as const;
const START: Record<Exclude<Schedule['every'], 'custom'>, Schedule> = {
  day: { every: 'day', hour: 9, minute: 0, days: [] },
  hour: { every: 'hour', minute: 0 },
  minutes: { every: 'minutes', count: 15 },
  seconds: { every: 'seconds', count: 30 },
  month: { every: 'month', day: 1, hour: 9, minute: 0 },
};

/** Written as an expression, it stays one, though it may come to say the same as one of the other choices */
const every = ref(scheduleOf(props.cron).every);
watch(
  () => props.cron,
  (cron) => {
    if (every.value !== 'custom') every.value = scheduleOf(cron).every;
  },
);
const schedule = computed((): Schedule => (every.value === 'custom' ? { every: 'custom', cron: props.cron } : scheduleOf(props.cron)));

function choose(next: Schedule['every']) {
  every.value = next;
  if (next !== 'custom') emit('change', cronOf(START[next]));
}

function write(changes: Record<string, number | number[] | undefined>) {
  if (Object.values(changes).includes(undefined)) return;
  emit('change', cronOf({ ...schedule.value, ...changes } as Schedule));
}
const toggle = (day: number, isOn: boolean) => {
  if (schedule.value.every !== 'day') return;
  const { days } = schedule.value;
  write({ days: isOn ? [...days, day] : days.filter((each) => each !== day) });
};

/** Those an hour or a minute can be parted into evenly, and the one there is */
const countsFrom = (now: number) =>
  [...new Set([1, 2, 3, 5, 10, 15, 20, 30, now])].toSorted((a, b) => a - b).map((value) => ({ value, label: String(value) }));

const now = useNow(() => 10_000);
const next = computed(() => nextRun(props.cron, now.value));
</script>
