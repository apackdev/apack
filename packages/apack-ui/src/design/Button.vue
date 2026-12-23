<template>
  <button
    :type="type"
    :disabled="disabled"
    :aria-busy="loading || undefined"
    :aria-disabled="loading || undefined"
    :class="[buttonClasses(variant, tone), variant !== 'link' && SIZES[size]]"
    @click.capture="loading && swallowPress($event)"
  >
    <Spinner v-if="loading" size="sm" />
    <component :is="icon" v-else-if="icon" :size="ICONS[size]" class="shrink-0" aria-hidden="true" />
    <slot />
  </button>
</template>

<script lang="ts">
export type { ButtonSize, ButtonTone, ButtonVariant } from './internal/button-classes.ts';
</script>

<script setup lang="ts">
import type { Component } from 'vue';
import { buttonClasses, swallowPress, type ButtonSize, type ButtonTone, type ButtonVariant } from './internal/button-classes.ts';
import Spinner from './Spinner.vue';

const SIZES: Record<ButtonSize, string> = { sm: 'h-6 gap-1 px-2 text-xs', md: 'h-7 gap-1.5 px-3 text-sm font-medium' };
const ICONS: Record<ButtonSize, number> = { sm: 12, md: 14 };

withDefaults(
  defineProps<{
    /** `link` is for words among others that do something: it has the size of the text it stands in, and no icon */
    variant?: ButtonVariant;
    tone?: ButtonTone;
    size?: ButtonSize;
    icon?: Component;
    /** Its work goes on: it turns a spinner, keeps the focus and takes no press */
    loading?: boolean;
    disabled?: boolean;
    type?: 'button' | 'submit' | 'reset';
  }>(),
  { variant: 'soft', tone: 'neutral', size: 'md', icon: undefined, type: 'button' },
);

defineSlots<{ default(): unknown }>();
</script>
