<template>
  <div :class="[FIELD_BOX, FIELD_SIZES[size], 'border-line-strong', $attrs.class]" :style="$attrs.style as StyleValue">
    <Spinner v-if="loading" size="sm" class="ml-2 text-fg-subtle" />
    <Search v-else :size="14" class="pointer-events-none ml-2 shrink-0 text-fg-subtle" aria-hidden="true" />
    <input
      ref="input"
      v-bind="{ ...$attrs, class: undefined, style: undefined }"
      type="text"
      role="searchbox"
      :class="[FIELD_INPUT, 'h-full px-2']"
      :aria-label="label"
      :value="modelValue"
      :placeholder="placeholder ?? label"
      :disabled="disabled"
      @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
      @keydown.esc="clearOnEscape"
    />
    <slot name="after" />
    <IconButton v-if="modelValue" :icon="X" label="Clear search" size="sm" class="mr-0.5 !h-5 !w-5" @click="clear" />
  </div>
</template>

<script setup lang="ts">
import { useTemplateRef, type StyleValue } from 'vue';
import { Search, X } from 'lucide-vue-next';
import IconButton from './IconButton.vue';
import { FIELD_BOX, FIELD_INPUT, FIELD_SIZES, type FieldSize } from './internal/use-field.ts';
import Spinner from './Spinner.vue';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    modelValue: string;
    /** What it searches, such as `Search notes`: its name, and what it says while it is empty */
    label?: string;
    placeholder?: string;
    size?: FieldSize;
    /** What was asked for is still being looked for */
    loading?: boolean;
    disabled?: boolean;
  }>(),
  { label: 'Search', size: 'md' },
);

const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

defineSlots<{ /** Inside the box, after what is written: how many were found, a filter */ after?(): unknown }>();

const input = useTemplateRef<HTMLInputElement>('input');

function clear() {
  emit('update:modelValue', '');
  input.value?.focus();
}

/** Escape empties it first. Empty already, it leaves the key to the dialog or the panel it is in */
function clearOnEscape(event: KeyboardEvent) {
  if (!props.modelValue || event.isComposing) return;
  event.preventDefault();
  event.stopPropagation();
  clear();
}

defineExpose({
  focus: () => input.value?.focus(),
  select: () => input.value?.select(),
});
</script>
