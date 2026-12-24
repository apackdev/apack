<template>
  <div
    v-if="visible"
    class="absolute bottom-2 left-1/2 z-panel -translate-x-1/2 rounded-lg border border-line-strong bg-overlay p-px shadow-popover"
  >
    <IconButton :icon="ArrowDown" label="Scroll to bottom" @click="$emit('click')" />
  </div>
</template>

<script setup lang="ts">
import { ArrowDown } from 'lucide-vue-next';
import IconButton from './IconButton.vue';

/** Leads back to the end of what grows there, over the element that scrolls */
defineProps<{ visible: boolean }>();
defineEmits<{ click: [] }>();
</script>
