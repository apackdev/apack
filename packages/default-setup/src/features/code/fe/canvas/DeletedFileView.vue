<template>
  <div class="flex h-full items-center justify-center bg-surface">
    <EmptyState :icon="FileX" title="File has been deleted" :text="`${filePath} no longer exists on disk.`">
      <Button size="sm" @click="emit('close')">Close tab</Button>
    </EmptyState>
  </div>
</template>

<script setup lang="ts">
import { FileX } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';

defineProps<{ filePath: string }>();
const emit = defineEmits<{ close: [] }>();
</script>
