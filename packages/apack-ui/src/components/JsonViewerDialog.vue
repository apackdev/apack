<template>
  <Dialog :open="modelValue" :title="title" size="full" @update:open="emit('update:modelValue', $event)">
    <div class="mb-5 rounded-md border border-line bg-sunken p-4">
      <DataRenderer :data="data" :default-expanded="true" :hide-expand="true" />
    </div>
  </Dialog>
</template>

<script setup lang="ts">
import Dialog from '../design/Dialog.vue';
import DataRenderer from './DataRenderer.vue';

withDefaults(
  defineProps<{
    modelValue: boolean;
    data: unknown;
    title?: string;
  }>(),
  { title: 'JSON Viewer' },
);

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();
</script>
