<template>
  <PopoverRoot v-model:open="isOpen">
    <PopoverTrigger v-if="$slots.trigger" as-child><slot name="trigger" :open="isOpen" /></PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        :reference="anchor"
        :side="side"
        :align="align"
        :side-offset="6"
        :collision-padding="8"
        :aria-label="label"
        class="flex max-h-[var(--reka-popover-content-available-height)] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-lg border border-line-strong bg-overlay text-fg shadow-popover outline-none"
        :class="[staysOpen ? 'z-panel' : 'z-popover', contentClass]"
        @open-auto-focus="focusFirstField"
        @interact-outside="leaveFocus"
        @close-auto-focus="giveFocusBack"
      >
        <slot :close="close" />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<script setup lang="ts">
import { watch } from 'vue';
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger, type ReferenceElement } from 'reka-ui';
import { useTrackedMenuOpen } from '@apackdev/sdk/fe';
import type { Side } from './internal/place-beside.ts';
import { focusFirstField } from './internal/first-field.ts';
import { useHeld } from './internal/use-held.ts';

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
    /** It is about the page, which goes on beside it: what is done there leaves it open, and what opens there lies over it */
    staysOpen?: boolean;
    contentClass?: string;
  }>(),
  { open: undefined, side: 'bottom', align: 'start' },
);

const emit = defineEmits<{ 'update:open': [open: boolean] }>();

defineSlots<{
  /** The one button that opens it */
  trigger?(scope: { open: boolean }): unknown;
  /** `close(then)` runs `then` once the focus is back, for what was chosen in it and may take the focus elsewhere */
  default(scope: { close: (then?: () => void) => void }): unknown;
}>();

const isOpen = useHeld(
  () => props.open,
  (open) => emit('update:open', open),
  false,
);

useTrackedMenuOpen(() => isOpen.value);

// A key may have opened it from elsewhere than its button, such as from the text being written. Pressed beside it, it leaves
// the focus where that press puts it
let focusedBefore: Element | null = null;
watch(
  isOpen,
  (open) => {
    if (open) focusedBefore = document.activeElement;
  },
  { flush: 'sync', immediate: true },
);

function leaveFocus(event: Event) {
  focusedBefore = null;
  if (props.staysOpen) event.preventDefault();
}

let next: (() => void) | undefined;
function close(then?: () => void) {
  next = then;
  isOpen.value = false;
}
function giveFocusBack(event: Event) {
  if (focusedBefore instanceof HTMLElement && focusedBefore !== document.body && focusedBefore.isConnected) {
    event.preventDefault();
    focusedBefore.focus({ preventScroll: true });
  }
  // With nothing else to have it, its button does, once every listener has heard that it is closed
  if (next) queueMicrotask(next);
  next = undefined;
}
</script>
