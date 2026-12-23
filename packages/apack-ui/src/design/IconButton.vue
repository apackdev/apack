<template>
  <button
    type="button"
    :disabled="disabled"
    :aria-label="label"
    :aria-pressed="pressed"
    :aria-current="current ? 'page' : undefined"
    :aria-keyshortcuts="shortcut && ariaShortcut(shortcut)"
    :aria-busy="loading || undefined"
    :aria-disabled="loading || undefined"
    class="relative"
    :class="[pressed || current ? buttonClasses('soft', 'accent') : buttonClasses(variant, tone), SIZES[size]]"
    v-bind="on"
    @click.capture="loading && swallowPress($event)"
  >
    <Spinner v-if="loading" size="sm" />
    <component :is="icon" v-else :size="ICONS[size]" aria-hidden="true" />
    <slot />
    <TooltipBubble v-if="anchor" :anchor="anchor" :text="label" :side="side" :shortcut="shortcut" />
  </button>
</template>

<script setup lang="ts">
import type { Component } from 'vue';
import { ariaShortcut, type Shortcut } from '@apackdev/sdk/utils/pure';
import { buttonClasses, swallowPress, type ButtonTone, type ButtonVariant } from './internal/button-classes.ts';
import type { Side } from './internal/place-beside.ts';
import TooltipBubble from './internal/TooltipBubble.vue';
import { useTooltip } from './internal/use-tooltip.ts';
import Spinner from './Spinner.vue';

const SIZES = { sm: 'h-6 w-6', md: 'h-7 w-7', lg: 'h-10 w-10' };
const ICONS = { sm: 14, md: 16, lg: 24 };

withDefaults(
  defineProps<{
    icon: Component;
    /** What it does: its name for a screen reader, and its tooltip */
    label: string;
    variant?: Exclude<ButtonVariant, 'link'>;
    tone?: ButtonTone;
    /** `lg` is for the window's toolbar */
    size?: keyof typeof SIZES;
    /** For a button that turns something on and off: whether it is on */
    pressed?: boolean;
    /** For a button that leads somewhere: whether that is what is open */
    current?: boolean;
    /** The keys that do the same, shown in the tooltip */
    shortcut?: Shortcut;
    /** Where the tooltip goes */
    side?: Side;
    loading?: boolean;
    disabled?: boolean;
  }>(),
  { variant: 'ghost', tone: 'neutral', size: 'md', pressed: undefined, shortcut: undefined, side: 'top' },
);

defineSlots<{ /** Drawn over the icon, such as a dot that says something is new */ default?(): unknown }>();

const { anchor, on } = useTooltip();
</script>
