<template>
  <div class="grid grid-cols-[minmax(auto,1fr),minmax(0,56rem),minmax(auto,1fr)] items-center border-b border-line py-3">
    <div class="flex items-center justify-between gap-6 pl-6 pr-4">
      <Button :icon="ChevronLeft" aria-label="Back" @click="emit('back')">
        <span class="hidden xl:inline">Back</span>
      </Button>
      <label :for="inputId" class="shrink-0 text-xs font-medium uppercase tracking-wider text-fg-muted">{{ label }}</label>
    </div>

    <!-- What the label names takes `inputId` -->
    <div class="flex items-center gap-4 pr-6">
      <slot :input-id="inputId" />
    </div>

    <div class="flex items-center justify-end gap-2 pr-6">
      <slot name="actions" />
      <Button v-if="!hideSave" variant="solid" tone="accent" :disabled="!isValid" @click="emit('save')">
        {{ isEditing ? 'Save' : 'Create' }}
      </Button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useId } from 'vue';
import { ChevronLeft } from 'lucide-vue-next';
import Button from './Button.vue';

const inputId = useId();

withDefaults(
  defineProps<{
    label?: string;
    isEditing?: boolean;
    isValid?: boolean;
    hideSave?: boolean;
  }>(),
  { label: 'Name', isValid: true },
);

const emit = defineEmits<{ back: []; save: [] }>();
</script>
