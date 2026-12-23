<template>
  <ThreadTabs v-if="visible" class="shrink-0">
    <template #end><IconButton :icon="X" label="Hide the tabs" size="sm" @click="emit('close')" /></template>
  </ThreadTabs>
</template>

<script setup lang="ts">
import { X } from 'lucide-vue-next';
import IconButton from '@apackdev/ui/design/IconButton';
import ThreadTabs from '../components/ThreadTabs.vue';

/** The tabs over the chat, for as long as they are asked for there */
defineProps<{ visible: boolean }>();
const emit = defineEmits<{ close: [] }>();
</script>
