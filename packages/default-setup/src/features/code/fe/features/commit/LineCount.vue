<template>
  <!-- Git counts no lines of what is no text -->
  <span
    v-if="count && !count.binary && (count.added || count.removed)"
    class="flex shrink-0 gap-1 text-2xs tabular-nums"
    data-testid="line-count"
  >
    <span v-if="count.added" class="text-success">+{{ count.added }}</span>
    <span v-if="count.removed" class="text-danger">−{{ count.removed }}</span>
  </span>
</template>

<script setup lang="ts">
/** How many lines a change adds and removes, where git counted them */
defineProps<{ count: { readonly added: number; readonly removed: number; readonly binary: boolean } | undefined }>();
</script>
