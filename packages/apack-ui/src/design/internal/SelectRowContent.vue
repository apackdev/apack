<template>
  <component :is="option.icon" v-if="option.icon" :size="14" class="shrink-0 text-fg-muted" aria-hidden="true" />
  <span class="min-w-0 flex-1">
    <span class="block truncate">{{ option.label }}</span>
    <span v-if="option.description" class="block truncate text-xs text-fg-subtle">{{ option.description }}</span>
  </span>
  <Check :size="14" class="shrink-0 text-accent" :class="!isChosen && 'invisible'" aria-hidden="true" />
</template>

<script setup lang="ts">
import { Check } from 'lucide-vue-next';
import type { SelectOption } from './select-options.ts';

defineProps<{ option: Omit<SelectOption<unknown>, 'value'>; isChosen: boolean }>();
</script>
