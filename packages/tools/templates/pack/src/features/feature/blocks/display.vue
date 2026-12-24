<script setup lang="ts">
defineProps<{ text?: string }>();
</script>

<template>
  <p class="p-2 text-sm">{{ text ?? '__LABEL__' }}</p>
</template>
