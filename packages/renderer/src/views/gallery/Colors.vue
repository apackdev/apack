<template>
  <Example of="Grounds, and text on them" wide>
    <div class="grid w-full grid-cols-7 gap-2">
      <div v-for="[name, ground] in GROUNDS" :key="name" class="rounded-md border border-line p-2 text-xs" :class="ground">
        <p class="font-mono">{{ name }}</p>
        <p class="text-fg-muted">fg-muted</p>
        <p v-if="name !== 'selected'" class="text-fg-subtle">fg-subtle</p>
        <p v-for="[tone, { text }] in TONES" :key="tone" :class="text">{{ tone }}</p>
      </div>
    </div>
  </Example>
  <Example of="Tones">
    <div v-for="[tone, { solid, tint, text, border }] in TONES" :key="tone" class="flex w-full gap-2 text-xs">
      <span class="flex-1 rounded-md px-2 py-1 text-fg-on-accent" :class="solid">{{ tone }}</span>
      <span class="flex-1 rounded-md px-2 py-1" :class="[tint, text]">on a tint</span>
      <span class="flex-1 rounded-md border px-2 py-1" :class="[border, text]">in a border</span>
    </div>
  </Example>
  <Example of="Sizes" stacked>
    <p v-for="[name, size] in SIZES" :key="name" class="flex items-baseline gap-3" :class="size">
      <span class="w-20 font-mono text-xs text-fg-subtle">{{ name }}</span>A pack brings the app its features
    </p>
    <div class="flex gap-2 text-xs text-fg-muted">
      <span class="rounded-md border border-line px-2 py-1">line</span>
      <span class="rounded-md border border-line-strong px-2 py-1">line-strong</span>
      <span class="rounded-lg border border-line-strong bg-overlay px-2 py-1 shadow-popover">shadow-popover</span>
    </div>
  </Example>
</template>

<script setup lang="ts">
import Example from './Example.vue';

const GROUNDS = Object.entries({
  base: 'bg-base',
  surface: 'bg-surface',
  raised: 'bg-raised',
  overlay: 'bg-overlay',
  sunken: 'bg-sunken',
  hover: 'bg-hover',
  selected: 'bg-selected',
});
const TONES = Object.entries({
  accent: { solid: 'bg-accent', tint: 'bg-accent/10', text: 'text-accent', border: 'border-accent' },
  success: { solid: 'bg-success', tint: 'bg-success/10', text: 'text-success', border: 'border-success' },
  warning: { solid: 'bg-warning', tint: 'bg-warning/10', text: 'text-warning', border: 'border-warning' },
  danger: { solid: 'bg-danger', tint: 'bg-danger/10', text: 'text-danger', border: 'border-danger' },
  info: { solid: 'bg-info', tint: 'bg-info/10', text: 'text-info', border: 'border-info' },
});
const SIZES = Object.entries({
  'text-2xs': 'text-2xs',
  'text-xs': 'text-xs',
  'text-sm': 'text-sm',
  'text-base': 'text-base',
  'text-lg': 'text-lg',
  'text-xl': 'text-xl',
});
</script>
