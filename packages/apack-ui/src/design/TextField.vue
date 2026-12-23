<template>
  <FieldFrame v-bind="frame">
    <div :class="bare ? 'flex min-w-0 flex-1 items-center' : [FIELD_BOX, FIELD_SIZES[size], fieldBorder(error)]">
      <component :is="icon" v-if="icon" :size="14" class="pointer-events-none ml-2 shrink-0 text-fg-subtle" aria-hidden="true" />
      <input
        ref="input"
        v-bind="control"
        :class="[FIELD_INPUT, 'h-full', !bare && 'px-2']"
        :type="type"
        :value="modelValue"
        :placeholder="placeholder"
        @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
      />
      <slot name="after" />
    </div>
  </FieldFrame>
</template>

<script setup lang="ts">
import { useTemplateRef, type Component } from 'vue';
import FieldFrame from './internal/FieldFrame.vue';
import { FIELD_BOX, FIELD_INPUT, FIELD_SIZES, fieldBorder, useField, type FieldProps, type FieldSize } from './internal/use-field.ts';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<
    FieldProps & {
      modelValue: string;
      type?: 'text' | 'password' | 'email' | 'url' | 'tel';
      placeholder?: string;
      size?: FieldSize;
      icon?: Component;
      /** Without a box, in the text of what is around it: a title that is changed where it stands, the field of a bar */
      bare?: boolean;
    }
  >(),
  { type: 'text', size: 'md' },
);

const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

defineSlots<{ /** Inside the box, after what is written: a button that shows a password, a unit */ after?(): unknown }>();

const { frame, control } = useField(props);
const input = useTemplateRef<HTMLInputElement>('input');

defineExpose({
  focus: () => input.value?.focus(),
  /** Chooses all that is written, or what is between two places in it. The same place twice puts the cursor there */
  select(from?: number, to = from) {
    if (from === undefined) input.value?.select();
    else input.value?.setSelectionRange(from, to!);
  },
});
</script>
