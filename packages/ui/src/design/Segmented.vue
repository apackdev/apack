<template>
  <FieldFrame v-bind="frame" :id="id">
    <!-- A set of radio buttons, which is what it is to the keyboard and to a screen reader: the arrows choose -->
    <div
      v-bind="control"
      :disabled="undefined"
      role="radiogroup"
      :aria-label="label"
      class="inline-flex w-fit max-w-full rounded-md border border-line bg-sunken p-0.5"
      :class="disabled && 'cursor-not-allowed opacity-50'"
    >
      <label
        v-for="option in options"
        :key="String(option.value)"
        class="relative inline-flex min-w-0 items-center gap-1.5 rounded px-2.5 transition-colors duration-fast has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent"
        :class="[
          FIELD_SIZES[size],
          option.value === modelValue ? 'bg-selected font-medium text-fg' : 'text-fg-muted',
          disabled || option.disabled ? 'cursor-not-allowed' : 'cursor-pointer hover:text-fg',
        ]"
      >
        <input
          type="radio"
          class="absolute inset-0 cursor-[inherit] appearance-none opacity-0"
          :name="id"
          :checked="option.value === modelValue"
          :disabled="disabled || option.disabled"
          @change="emit('update:modelValue', option.value)"
        />
        <component :is="option.icon" v-if="option.icon" :size="13" class="shrink-0" aria-hidden="true" />
        <span class="truncate">{{ option.label }}</span>
      </label>
    </div>
  </FieldFrame>
</template>

<script lang="ts">
import type { Component } from 'vue';

export interface SegmentedOption<T> {
  value: T;
  label: string;
  icon?: Component;
  disabled?: boolean;
}
</script>

<script setup lang="ts" generic="T extends string | number | boolean | null">
import FieldFrame from './internal/FieldFrame.vue';
import { FIELD_SIZES, useField, type FieldProps, type FieldSize } from './internal/use-field.ts';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<FieldProps & { modelValue: T | undefined; options: readonly SegmentedOption<T>[]; size?: FieldSize }>(),
  { size: 'md' },
);
const emit = defineEmits<{ 'update:modelValue': [value: T] }>();

const { id, frame, control } = useField(props);
</script>
