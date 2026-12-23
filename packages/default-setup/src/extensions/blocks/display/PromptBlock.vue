<template>
  <p class="text-base font-medium text-fg">{{ content }}</p>
</template>

<script setup lang="ts">
defineProps<{ content: string }>();
</script>
