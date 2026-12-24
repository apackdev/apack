<template>
  <FieldFrame v-bind="frame">
    <div :class="[FIELD_BOX, FIELD_SIZES.md, fieldBorder(error)]">
      <input
        ref="input"
        v-bind="control"
        :class="[FIELD_INPUT, 'h-full px-2 tabular-nums']"
        type="number"
        :value="text"
        :min="min"
        :max="max"
        :step="step"
        :placeholder="placeholder"
        @input="read($event.target as HTMLInputElement)"
      />
      <span v-if="unit" class="shrink-0 pr-2 text-xs text-fg-subtle">{{ unit }}</span>
    </div>
  </FieldFrame>
</template>

<script setup lang="ts">
import { ref, useTemplateRef, watch } from 'vue';
import FieldFrame from './internal/FieldFrame.vue';
import { FIELD_BOX, FIELD_INPUT, FIELD_SIZES, fieldBorder, useField, type FieldProps } from './internal/use-field.ts';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<
    FieldProps & {
      /** `undefined` while nothing is written */
      modelValue: number | undefined;
      min?: number;
      max?: number;
      /** How far an arrow key moves it, and what it is a multiple of; `any` for no multiple */
      step?: number | 'any';
      unit?: string;
      placeholder?: string;
    }
  >(),
  { step: 'any' },
);

const emit = defineEmits<{ 'update:modelValue': [value: number | undefined] }>();

const { frame, control } = useField(props);
const input = useTemplateRef<HTMLInputElement>('input');

// What is written, which is not always how the number is: `1.0` on the way to `1.05` is left as it is
const text = ref(props.modelValue?.toString() ?? '');

function read(element: HTMLInputElement) {
  text.value = element.value;
  // Half a number, such as a minus on its own, is nothing yet
  if (element.validity.badInput) return;
  emit('update:modelValue', element.value === '' ? undefined : Number(element.value));
}

watch(
  () => props.modelValue,
  (value) => {
    const written = text.value === '' ? undefined : Number(text.value);
    if (written !== value) text.value = value?.toString() ?? '';
  },
);

defineExpose({
  focus: () => input.value?.focus(),
  select: () => input.value?.select(),
});
</script>
