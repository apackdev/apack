<template>
  <aside :aria-label="label" class="relative flex h-full min-w-0 flex-col border-l border-line bg-base">
    <div class="flex-grow overflow-y-auto overflow-x-hidden"><slot /></div>
  </aside>
</template>

<script setup lang="ts">
defineProps<{ label: string }>();
</script>
