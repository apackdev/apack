<template>
  <div class="flex flex-col items-center justify-center gap-1 px-6 py-10 text-center">
    <component :is="icon" v-if="icon" :size="24" class="mb-2 text-fg-subtle" aria-hidden="true" />
    <p class="text-base font-medium text-fg">{{ title }}</p>
    <p v-if="text" class="max-w-sm text-sm text-fg-muted">{{ text }}</p>
    <div v-if="$slots.default" class="mt-3 flex flex-wrap items-center justify-center gap-2"><slot /></div>
  </div>
</template>

<script setup lang="ts">
import type { Component } from 'vue';

defineProps<{ title: string; text?: string; icon?: Component }>();

defineSlots<{ /** What can be done about it: a button or two */ default?(): unknown }>();
</script>
