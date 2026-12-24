<template>
  <div class="flex flex-col gap-1.5">
    <PRTextField v-model="text" :label="label" :placeholder="placeholder" class="max-h-40" />
    <div class="flex gap-1.5">
      <Button variant="solid" tone="accent" size="sm" :loading="writes.length > 0" :disabled="!text.trim()" @click="emit('submit', text)">{{
        action
      }}</Button>
      <Button v-if="cancellable" size="sm" @click="emit('cancel')">Cancel</Button>
    </div>
  </div>
</template>

<script setup lang="ts">
import Button from '@apackdev/ui/design/Button';
import PRTextField from './PRTextField.vue';
import { useDiscussion } from './useDiscussion.ts';

/** A comment being written: a new one, a reply, or one that is changed. It is let go of once GitHub has taken it */
const text = defineModel<string>({ required: true });
defineProps<{ label: string; placeholder?: string; /** What its button is called */ action: string; cancellable?: boolean }>();
const emit = defineEmits<{ submit: [text: string]; cancel: [] }>();

const { writes } = useDiscussion();
</script>
