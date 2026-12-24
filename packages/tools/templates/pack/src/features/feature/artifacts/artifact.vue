<script setup lang="ts">
import type { ArtifactItem } from '@apackdev/sdk/artifacts';
import { __ICON__ } from 'lucide-vue-next';

defineProps<{ artifact: ArtifactItem }>();
</script>

<template>
  <div class="p-4">
    <div class="mb-2 flex items-center gap-2">
      <__ICON__ class="h-4 w-4" />
      <span class="text-sm font-medium">{{ artifact.title }}</span>
    </div>
    <pre class="text-xs text-fg-muted">{{ artifact.content }}</pre>
  </div>
</template>
