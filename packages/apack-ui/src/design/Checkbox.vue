<template>
  <div class="flex min-w-0 items-start gap-2" :class="frame.class" :style="frame.style">
    <span class="relative mt-px inline-flex h-4 w-4 shrink-0">
      <input
        v-bind="control"
        type="checkbox"
        class="peer h-4 w-4 cursor-pointer appearance-none rounded border border-line-strong bg-raised transition-colors duration-fast checked:border-accent checked:bg-accent indeterminate:border-accent indeterminate:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
        :checked="modelValue"
        :indeterminate="indeterminate"
        @change="change($event.target as HTMLInputElement)"
      />
      <component
        :is="indeterminate ? Minus : Check"
        :size="12"
        :stroke-width="3"
        class="pointer-events-none absolute inset-0.5 text-fg-on-accent"
        :class="indeterminate || modelValue ? 'opacity-100' : 'opacity-0'"
        aria-hidden="true"
      />
    </span>
    <ChoiceWords :id="id" :label="label" :hide-label="hideLabel" :hint="hint" :error="error" :disabled="disabled" />
  </div>
</template>

<script setup lang="ts">
import { Check, Minus } from 'lucide-vue-next';
import ChoiceWords from './internal/ChoiceWords.vue';
import { useField, type FieldProps } from './internal/use-field.ts';

defineOptions({ inheritAttrs: false });

const props = defineProps<
  FieldProps & {
    modelValue: boolean;
    /** Some of what it stands for is chosen and some is not. A press chooses all of it */
    indeterminate?: boolean;
  }
>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();

const { id, frame, control } = useField(props);

function change(box: HTMLInputElement) {
  const { checked } = box;
  // A press has changed what the box shows, which is what it is given and stays so when the change isn't taken
  box.checked = props.modelValue;
  box.indeterminate = props.indeterminate;
  emit('update:modelValue', checked);
}
</script>
