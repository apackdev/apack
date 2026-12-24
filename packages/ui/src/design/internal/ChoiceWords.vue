<template>
  <div v-if="!hideLabel || error || hint" class="min-w-0">
    <label v-if="!hideLabel" :for="id" class="text-sm" :class="disabled ? 'cursor-not-allowed text-fg-subtle' : 'cursor-pointer text-fg'">
      {{ label }}
    </label>
    <p v-if="error" :id="`${id}-note`" class="text-xs text-danger">{{ error }}</p>
    <p v-else-if="hint" :id="`${id}-note`" class="text-xs text-fg-subtle">{{ hint }}</p>
  </div>
</template>

<script setup lang="ts">
/** The words beside a switch or a checkbox, which `FieldFrame` has above a field */
defineProps<{ id: string; label: string; hideLabel?: boolean; hint?: string; error?: string; disabled?: boolean }>();
</script>
