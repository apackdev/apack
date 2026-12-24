<template>
  <!-- Something to know of the repository, in a line over what the panel is for -->
  <div class="shrink-0 border-b border-line px-3 py-1.5 text-xs text-fg-muted">
    <div class="flex items-center gap-2">
      <p role="status" class="min-w-0 flex-1 break-words"><slot /></p>
      <slot name="action" />
      <IconButton v-if="dismissible" :icon="X" label="Dismiss" size="sm" @click="emit('dismiss')" />
    </div>
    <slot name="below" />
  </div>
</template>

<script setup lang="ts">
import { X } from 'lucide-vue-next';
import IconButton from '@apackdev/ui/design/IconButton';

defineProps<{ dismissible?: boolean }>();
const emit = defineEmits<{ dismiss: [] }>();
defineSlots<{
  default(): unknown;
  /** A button for what can be done about it */
  action?(): unknown;
  /** More than a button, over the whole width */
  below?(): unknown;
}>();
</script>
