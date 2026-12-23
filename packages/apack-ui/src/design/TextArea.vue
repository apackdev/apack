<template>
  <FieldFrame v-bind="frame">
    <div :class="[FIELD_BOX, fieldBorder(error)]">
      <textarea
        ref="input"
        v-bind="control"
        :class="[FIELD_INPUT, 'block resize-y px-2 py-1.5 text-sm', mono && 'font-mono']"
        :style="{ fieldSizing: 'content', minHeight: height(rows), maxHeight: height(Math.max(rows, maxRows)) }"
        :value="modelValue"
        :placeholder="placeholder"
        @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
      />
    </div>
  </FieldFrame>
</template>

<script setup lang="ts">
import { useTemplateRef } from 'vue';
import FieldFrame from './internal/FieldFrame.vue';
import { FIELD_BOX, FIELD_INPUT, fieldBorder, useField, type FieldProps } from './internal/use-field.ts';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<
    FieldProps & {
      modelValue: string;
      placeholder?: string;
      /** How many lines it is tall when it holds fewer. It grows with what is written, up to `maxRows` */
      rows?: number;
      maxRows?: number;
      /** For code, or anything whose columns matter */
      mono?: boolean;
    }
  >(),
  { rows: 3, maxRows: 14 },
);

const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const { frame, control } = useField(props);
const input = useTemplateRef<HTMLTextAreaElement>('input');

/** So many lines of its own text and the room above and below them */
const height = (rows: number) => `calc(${rows} * 1lh + 12px)`;

defineExpose({
  focus: () => input.value?.focus(),
  select: () => input.value?.select(),
});
</script>
