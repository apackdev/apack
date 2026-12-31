<template>
  <span v-if="hasChecks" class="inline-flex h-5 w-3.5 shrink-0 items-center">
    <Check v-if="item.checked" :size="14" aria-hidden="true" />
  </span>
  <span v-if="hasIcons" class="inline-flex h-5 w-3.5 shrink-0 items-center justify-center" :class="!item.danger && 'text-fg-muted'">
    <component :is="item.icon" v-if="item.icon" :size="14" aria-hidden="true" />
  </span>
  <span class="min-w-0 flex-1">
    <span class="block truncate">{{ item.label }}</span>
    <span v-if="item.description" :id="descriptionId" class="block text-xs" :class="!item.danger && 'text-fg-subtle'">{{
      item.description
    }}</span>
  </span>
</template>

<script setup lang="ts">
import { Check } from 'lucide-vue-next';
import type { MenuAction } from './menu-items.ts';

defineProps<{ item: MenuAction; descriptionId: string; hasChecks: boolean; hasIcons: boolean }>();
</script>
