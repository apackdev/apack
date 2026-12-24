<template>
  <div class="flex min-w-0 flex-col gap-1">
    <label v-if="!hideLabel" :for="id" class="w-fit text-sm font-medium text-fg">{{ label }}</label>
    <slot />
    <p v-if="error" :id="`${id}-note`" class="text-xs text-danger">{{ error }}</p>
    <p v-else-if="hint" :id="`${id}-note`" class="text-xs text-fg-subtle">{{ hint }}</p>
  </div>
</template>

<script setup lang="ts">
defineProps<{ id: string; label: string; hideLabel?: boolean; hint?: string; error?: string }>();
</script>
