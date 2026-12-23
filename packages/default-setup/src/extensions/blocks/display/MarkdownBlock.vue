<template>
  <div class="overflow-hidden rounded-lg border border-line bg-surface">
    <header v-if="label" class="flex h-8 items-center justify-between border-b border-line pl-3 pr-1">
      <span class="truncate text-xs font-medium text-fg-muted">{{ label }}</span>
      <CopyButton :text="content" />
    </header>
    <div class="max-h-80 overflow-y-auto px-3 py-2.5">
      <TiptapEditor mode="viewer" variant="chat" :model-value="content" />
    </div>
  </div>
</template>

<script setup lang="ts">
import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';
import CopyButton from '@apackdev/ui/design/CopyButton';

defineProps<{
  content: string;
  label?: string;
}>();
</script>
