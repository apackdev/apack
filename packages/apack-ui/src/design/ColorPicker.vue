<template>
  <Popover v-model:open="isOpen" :label="label" content-class="p-2">
    <template #trigger>
      <button
        v-bind="$attrs"
        type="button"
        class="inline-flex shrink-0 rounded-md border border-line-strong transition-[filter] duration-fast hover:brightness-90 disabled:cursor-not-allowed disabled:opacity-50"
        :class="[size === 'sm' ? 'h-5 w-5' : 'h-7 w-7', !modelValue && 'bg-raised']"
        :style="{ backgroundColor: modelValue || undefined }"
        :title="label"
        :aria-label="modelValue ? `${label}: ${nameOf(modelValue)}` : `${label}: none`"
        :disabled="disabled"
      />
    </template>
    <div role="group" :aria-label="label" class="grid grid-cols-5 gap-1.5">
      <button
        v-for="color in offered"
        :key="color"
        type="button"
        class="inline-flex h-7 w-7 items-center justify-center rounded-md text-white transition-[filter] duration-fast hover:brightness-90"
        :title="nameOf(color)"
        :aria-label="nameOf(color)"
        :aria-pressed="isSame(color, modelValue)"
        :style="{ backgroundColor: color }"
        @click="choose(color)"
      >
        <Check v-if="isSame(color, modelValue)" :size="14" aria-hidden="true" />
      </button>
    </div>
    <Button v-if="allowClear && modelValue" class="mt-2 w-full" variant="ghost" size="sm" @click="choose(null)">No color</Button>
  </Popover>
</template>

<script lang="ts">
export { DEFAULT_COLORS } from './internal/colors.ts';
</script>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { Check } from 'lucide-vue-next';
import Button from './Button.vue';
import { COLOR_NAMES, DEFAULT_COLORS } from './internal/colors.ts';
import Popover from './Popover.vue';

// The attributes go to the button, which is the control: an `id` for its label, a description
defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    modelValue: string | null | undefined;
    /** What gets the color: `Color of Urgent` */
    label: string;
    colors?: readonly string[];
    /** Offers to have none */
    allowClear?: boolean;
    size?: 'sm' | 'md';
    disabled?: boolean;
  }>(),
  { colors: () => DEFAULT_COLORS, size: 'md' },
);

const emit = defineEmits<{ 'update:modelValue': [color: string | null] }>();

const isOpen = ref(false);
const isSame = (a: string, b: string | null | undefined) => a.toLowerCase() === b?.toLowerCase();
const nameOf = (color: string) => COLOR_NAMES[color.toUpperCase()] ?? color;

/** The one it has is among them, wherever it came from */
const offered = computed(() => {
  const { modelValue, colors } = props;
  return !modelValue || colors.some((color) => isSame(color, modelValue)) ? colors : [...colors, modelValue];
});

function choose(color: string | null) {
  isOpen.value = false;
  emit('update:modelValue', color);
}
</script>
