<template>
  <!-- What it shows is in the table of days too, which is what a screen reader is given -->
  <div class="grid grid-cols-[auto_1fr] gap-x-2 pt-2 text-2xs tabular-nums text-fg-subtle" aria-hidden="true">
    <div class="relative w-10">
      <span v-for="mark in marks" :key="mark" class="absolute right-0 translate-y-1/2" :style="{ bottom: at(mark) }">{{
        format(mark)
      }}</span>
    </div>
    <div class="relative h-32">
      <div
        v-for="mark in marks"
        :key="mark"
        class="absolute inset-x-0 border-t"
        :class="mark === 0 ? 'border-line-strong' : 'border-line'"
        :style="{ bottom: at(mark) }"
      />
      <div class="absolute inset-0 flex">
        <Tooltip v-for="{ day, value, says } in days" :key="day" :text="`${formatDate(day)}: ${says}`">
          <div class="group flex h-full min-w-0 flex-1 items-end justify-center px-px">
            <div class="w-full max-w-5 rounded-t bg-accent group-hover:brightness-90" :style="{ height: at(value) }" />
          </div>
        </Tooltip>
      </div>
    </div>
    <div class="relative col-start-2 h-5">
      <template v-for="({ day }, index) in days" :key="day">
        <span
          v-if="(days.length - 1 - index) % 7 === 0"
          class="absolute top-1.5 -translate-x-1/2 whitespace-nowrap"
          :style="{ left: `${((index + 0.5) / days.length) * 100}%` }"
          >{{ formatDate(day) }}</span
        >
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
// How much there was each day, a column a day
import { computed } from 'vue';
import Tooltip from '@apackdev/ui/design/Tooltip';
import { formatDate } from '@apackdev/ui/format';
import { marksTo } from './scale.ts';

const props = defineProps<{
  /** The oldest first. `says` is its value in words */
  days: ReadonlyArray<{ readonly day: number; readonly value: number; readonly says: string }>;
  /** How the marks of the axis are written */
  format: (value: number) => string;
  /** It counts whole things, of which there is no half */
  isWhole?: boolean;
}>();

const marks = computed(() => marksTo(Math.max(...props.days.map(({ value }) => value)), props.isWhole));
const at = (value: number) => `${(value / marks.value.at(-1)!) * 100}%`;
</script>
