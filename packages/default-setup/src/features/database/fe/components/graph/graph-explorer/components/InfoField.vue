<template>
  <div>
    <div
      :class="[
        'block font-medium text-gray-500 dark:text-gray-400',
        small ? 'text-xs' : 'text-xs'
      ]"
    >
      {{ label }}
    </div>
    <p 
      :class="[
        'text-neutral-100 dark:text-gray-100 break-all',
        small ? 'text-xs' : 'text-sm',
        monospace && 'font-mono'
      ]"
    >
      {{ value }}
    </p>
  </div>
</template>

<script setup lang="ts">
interface Props {
  label: string;
  value: string;
  monospace?: boolean;
  small?: boolean;
}

defineProps<Props>();
</script> 