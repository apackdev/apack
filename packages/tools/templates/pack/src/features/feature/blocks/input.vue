<script setup lang="ts">
import Button from '@apackdev/ui/design/Button';

defineProps<{ blockId: string; label?: string; disabled?: boolean; response?: unknown }>();
defineEmits<{ submit: [response: unknown]; cancel: [] }>();
</script>

<template>
  <div class="space-y-2 p-2">
    <p class="text-sm">{{ label ?? '__LABEL__' }}</p>
    <p v-if="disabled && response" class="text-xs text-fg-muted">{{ response }}</p>
    <div v-else class="flex gap-2">
      <Button :disabled="disabled" @click="$emit('submit', true)">Submit</Button>
      <Button :disabled="disabled" variant="ghost" @click="$emit('cancel')">Cancel</Button>
    </div>
  </div>
</template>
