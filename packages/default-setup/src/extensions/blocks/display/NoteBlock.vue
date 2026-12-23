<template>
  <div class="flex gap-2.5 rounded-lg px-3 py-2.5" :class="LOOKS[variant].box">
    <component :is="LOOKS[variant].icon" :size="14" class="mt-0.5 shrink-0" :class="LOOKS[variant].tone" aria-hidden="true" />
    <div class="min-w-0">
      <p class="text-sm font-medium" :class="LOOKS[variant].tone">{{ label }}</p>
      <p class="mt-0.5 whitespace-pre-wrap break-words text-base text-fg">{{ content }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { CircleCheck, CircleX, Info, TriangleAlert } from 'lucide-vue-next';

withDefaults(
  defineProps<{
    content: string;
    variant?: 'info' | 'warning' | 'error' | 'success';
    label?: string;
  }>(),
  { variant: 'info', label: 'Note' },
);

const LOOKS = {
  info: { icon: Info, box: 'bg-raised', tone: 'text-fg-muted' },
  warning: { icon: TriangleAlert, box: 'bg-warning/10', tone: 'text-warning' },
  error: { icon: CircleX, box: 'bg-danger/10', tone: 'text-danger' },
  success: { icon: CircleCheck, box: 'bg-success/10', tone: 'text-success' },
};
</script>
