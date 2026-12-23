<template>
  <Tooltip :text="path" repeats>
    <!-- It is cut at its start, since its end says which one it is -->
    <span class="min-w-0 truncate text-left font-mono" dir="rtl"><bdi>{{ path }}</bdi></span>
  </Tooltip>
</template>

<script setup lang="ts">
import Tooltip from '@apackdev/ui/design/Tooltip';

/** The path of a file or a folder, as much of it as there is room for */
defineProps<{ path: string }>();
</script>
