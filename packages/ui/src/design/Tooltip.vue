<template>
  <Slot v-bind="{ ...$attrs, ...on }" :aria-description="disabled || repeats ? undefined : text"><slot /></Slot>
  <TooltipBubble v-if="anchor && !disabled" :anchor="anchor" :text="text" :side="side" :shortcut="shortcut" />
</template>

<script lang="ts">
export type { Side as TooltipSide } from './internal/place-beside.ts';
</script>

<script setup lang="ts">
import { Slot } from 'reka-ui';
import type { Shortcut } from '@apackdev/sdk/utils/pure';
import type { Side } from './internal/place-beside.ts';
import TooltipBubble from './internal/TooltipBubble.vue';
import { useTooltip } from './internal/use-tooltip.ts';

defineOptions({ inheritAttrs: false });

withDefaults(
  defineProps<{
    text: string;
    side?: Side;
    shortcut?: Shortcut;
    /** Shows nothing, for words that are of use only some of the time */
    disabled?: boolean;
    /** The words are those of the element itself, cut short on screen, so a screen reader isn't told them twice */
    repeats?: boolean;
  }>(),
  { side: 'top', shortcut: undefined },
);

defineSlots<{ /** The one element it is about */ default(): unknown }>();

const { anchor, on } = useTooltip();
</script>
