<template>
  <button
    type="button"
    role="switch"
    :aria-checked="modelValue"
    :aria-labelledby="labelId"
    @click="toggle"
    class="relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none"
    :class="modelValue ? 'bg-primary-600' : 'bg-neutral-700'"
  >
    <span
      class="inline-block h-4 w-4 transform rounded-full bg-white transition-transform"
      :class="modelValue ? 'translate-x-6' : 'translate-x-1'"
    />
  </button>
</template>

<script setup lang="ts">
const props = defineProps<{
  modelValue: boolean;
  /** The id of the text beside the switch that says what it turns on */
  labelId: string;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
}>();

function toggle() {
  emit('update:modelValue', !props.modelValue);
}
</script>
