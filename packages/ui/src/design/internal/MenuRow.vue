<template>
  <span v-if="hasChecks" class="inline-flex w-3.5 shrink-0"><Check v-if="item.checked" :size="14" aria-hidden="true" /></span>
  <span v-if="hasIcons" class="inline-flex w-3.5 shrink-0 justify-center" :class="!item.danger && 'text-fg-muted'">
    <component :is="item.icon" v-if="item.icon" :size="14" aria-hidden="true" />
  </span>
  <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
</template>

<script setup lang="ts">
import { Check } from 'lucide-vue-next';
import type { MenuAction } from './menu-items.ts';

defineProps<{ item: MenuAction; hasChecks: boolean; hasIcons: boolean }>();
</script>
