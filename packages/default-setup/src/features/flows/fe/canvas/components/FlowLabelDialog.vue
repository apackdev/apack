<template>
  <Dialog
    :open="modelValue"
    size="sm"
    title="Edit Flow Label"
    description="Update the label for the current flow."
    action="Save"
    :action-disabled="!localLabel.trim()"
    @update:open="cancel"
    @submit="emit('save', localLabel.trim())"
  >
    <TextField v-model="localLabel" label="Flow label" hide-label placeholder="Enter flow label" />
  </Dialog>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import Dialog from '@apackdev/ui/design/Dialog';
import TextField from '@apackdev/ui/design/TextField';

interface Props {
  modelValue: boolean;
  flowLabel?: string;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  'cancel': [];
  'save': [label: string];
}>();

const localLabel = ref('');

// Update local label when prop changes
watch(
  () => props.flowLabel,
  (newLabel) => {
    localLabel.value = newLabel || '';
  },
  { immediate: true },
);

function cancel() {
  emit('update:modelValue', false);
  emit('cancel');
}
</script>
