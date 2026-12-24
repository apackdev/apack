<template>
  <IconButton
    :icon="X"
    :label="`Remove ${name}`"
    variant="solid"
    size="sm"
    class="!absolute -right-1.5 -top-1.5 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
  />
</template>

<script setup lang="ts">
import { X } from 'lucide-vue-next';
import IconButton from '@apackdev/ui/design/IconButton';

/** Takes something off a message that is being written, at the corner of what stands for it */
defineProps<{ name: string }>();
</script>
