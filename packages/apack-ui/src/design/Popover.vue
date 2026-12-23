<template>
  <PopoverRoot v-model:open="isOpen">
    <PopoverTrigger v-if="$slots.trigger" as-child><slot name="trigger" :open="isOpen" /></PopoverTrigger>
    <PopoverAnchor v-if="anchor" :reference="anchor" />
    <PopoverPortal>
      <PopoverContent
        :side="side"
        :align="align"
        :side-offset="6"
        :collision-padding="8"
        :aria-label="label"
        class="z-popover flex max-h-[var(--reka-popover-content-available-height)] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-lg border border-line-strong bg-overlay text-fg shadow-popover outline-none"
        :class="contentClass"
        @open-auto-focus="focusFirstField"
      >
        <slot :close="() => (isOpen = false)" />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<script setup lang="ts">
import { PopoverAnchor, PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger, type ReferenceElement } from 'reka-ui';
import type { Side } from './internal/place-beside.ts';
import { focusFirstField } from './internal/first-field.ts';
import { useHeld } from './internal/use-held.ts';
import { useReportedOpen } from './internal/use-reported-open.ts';

const props = withDefaults(
  defineProps<{
    /** What it is, for a screen reader: `Filters`, `Choose a colour` */
    label: string;
    /** Whether it is open, for whoever has to know or say so; left out, its trigger alone opens and closes it */
    open?: boolean;
    side?: Side;
    align?: 'start' | 'center' | 'end';
    /** What it stands beside when that isn't its trigger: a rectangle on the page, such as that of a selection */
    anchor?: ReferenceElement;
    contentClass?: string;
  }>(),
  { open: undefined, side: 'bottom', align: 'start' },
);

const emit = defineEmits<{ 'update:open': [open: boolean] }>();

defineSlots<{
  /** The one button that opens it */
  trigger?(scope: { open: boolean }): unknown;
  default(scope: { close: () => void }): unknown;
}>();

const isOpen = useHeld(
  () => props.open,
  (open) => emit('update:open', open),
  false,
);

useReportedOpen(() => isOpen.value);
</script>
