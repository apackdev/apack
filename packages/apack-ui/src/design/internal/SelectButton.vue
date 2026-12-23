<template>
  <button
    type="button"
    :class="[
      'flex w-full min-w-0 items-center gap-2 rounded-md border bg-raised px-2 text-left text-fg transition-colors duration-fast enabled:hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50',
      FIELD_SIZES[size],
      fieldBorder(error),
    ]"
  >
    <component :is="chosen.icon" v-if="chosen?.icon" :size="14" class="shrink-0 text-fg-muted" aria-hidden="true" />
    <span class="min-w-0 flex-1 truncate" :class="!chosen && 'text-fg-subtle'">{{ chosen?.label ?? placeholder }}</span>
    <ChevronsUpDown :size="13" class="shrink-0 text-fg-subtle" aria-hidden="true" />
  </button>
</template>

<script setup lang="ts">
import { ChevronsUpDown } from 'lucide-vue-next';
import type { SelectOption } from './select-options.ts';
import { FIELD_SIZES, fieldBorder, type FieldSize } from './use-field.ts';

defineProps<{ chosen?: Omit<SelectOption<unknown>, 'value'>; placeholder: string; size: FieldSize; error?: string }>();
</script>
