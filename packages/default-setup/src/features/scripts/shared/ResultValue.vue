<template>
  <div v-if="typeof value === 'string'" class="relative min-h-6">
    <p class="whitespace-pre-wrap break-words pr-8 text-sm" :class="value === '' && 'text-fg-subtle'">{{ value || 'An empty text' }}</p>
    <CopyButton v-if="value" :text="value" class="absolute right-0 top-0" />
  </div>
  <DataRenderer v-else :data="value" />
</template>

<script setup lang="ts">
import DataRenderer from '@apackdev/ui/components/DataRenderer';
import CopyButton from '@apackdev/ui/design/CopyButton';

/** What a script or a step answered: a text as it is read, anything else by its parts */
defineProps<{ value: unknown }>();
</script>
