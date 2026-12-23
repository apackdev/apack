<template>
  <div class="flex min-w-0 items-start gap-2" :class="frame.class" :style="frame.style">
    <button
      v-bind="control"
      type="button"
      role="switch"
      :aria-checked="modelValue"
      class="relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full transition-colors duration-fast disabled:cursor-not-allowed disabled:opacity-50"
      :class="modelValue ? 'bg-accent' : 'bg-line-strong'"
      @click="emit('update:modelValue', !modelValue)"
    >
      <span
        class="inline-block h-3.5 w-3.5 rounded-full bg-fg-on-accent shadow-sm transition-transform duration-fast"
        :class="modelValue ? 'translate-x-4' : 'translate-x-0.5'"
      />
    </button>
    <ChoiceWords :id="id" :label="label" :hide-label="hideLabel" :hint="hint" :error="error" :disabled="disabled" />
  </div>
</template>

<script setup lang="ts">
import ChoiceWords from './internal/ChoiceWords.vue';
import { useField, type FieldProps } from './internal/use-field.ts';

defineOptions({ inheritAttrs: false });

const props = defineProps<FieldProps & { modelValue: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();

const { id, frame, control } = useField(props);
</script>
