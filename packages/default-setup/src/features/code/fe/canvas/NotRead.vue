<template>
  <div class="flex h-full items-center justify-center bg-surface">
    <EmptyState v-if="failure !== undefined" role="alert" :icon="FileWarning" :title="`${name} could not be opened`" :text="failure">
      <Button size="sm" @click="emit('retry')">Try again</Button>
    </EmptyState>
    <Spinner v-else :label="`Opening ${name}`" class="waiting text-fg-subtle" />
  </div>
</template>

<script setup lang="ts">
import { FileWarning } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import Spinner from '@apackdev/ui/design/Spinner';

/** In the place of what a tab holds until that is read, or where it can't be */
defineProps<{ name: string; failure?: string }>();
const emit = defineEmits<{ retry: [] }>();
</script>

<style scoped>
/* A file is there in a moment, and nothing flashes up for it */
.waiting {
  animation: appear 0s 300ms backwards;
}
@keyframes appear {
  from {
    visibility: hidden;
  }
}
</style>
