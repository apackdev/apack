<template>
  <FieldFrame v-bind="frame">
    <div class="flex items-center gap-3">
      <!-- The accent that is made to be read on the page: for the darker one a browser draws a white track in the dark theme -->
      <input
        ref="input"
        v-bind="control"
        type="range"
        class="h-4 min-w-0 flex-1 cursor-pointer rounded-full accent-[rgb(var(--accent-text))] disabled:cursor-not-allowed disabled:opacity-50"
        :min="min"
        :max="max"
        :step="step"
        :value="modelValue"
        :aria-valuetext="unit || format ? written : undefined"
        @input="emit('update:modelValue', Number(($event.target as HTMLInputElement).value))"
      />
      <output :for="id" class="min-w-10 shrink-0 text-right text-sm tabular-nums text-fg-muted">{{ written }}</output>
    </div>
  </FieldFrame>
</template>

<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import FieldFrame from './internal/FieldFrame.vue';
import { useField, type FieldProps } from './internal/use-field.ts';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<
    FieldProps & {
      modelValue: number;
      min: number;
      max: number;
      step?: number;
      unit?: string;
      /** Writes a value that is more than a number and its unit, such as a time */
      format?: (value: number) => string;
    }
  >(),
  { step: 1 },
);
const emit = defineEmits<{ 'update:modelValue': [value: number] }>();

const { id, frame, control } = useField(props);
const written = computed(
  () =>
    props.format?.(props.modelValue)
    ?? [props.modelValue, props.unit].filter((part) => part !== undefined).join(props.unit === '%' ? '' : ' '),
);

const input = useTemplateRef('input');
defineExpose({ focus: () => input.value?.focus() });
</script>
