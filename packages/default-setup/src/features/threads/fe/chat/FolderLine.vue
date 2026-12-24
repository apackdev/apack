<template>
  <!-- Drawn over the page, since the chat cuts off what stands over its edge -->
  <Teleport to="body">
    <Tooltip v-if="edge" :text="folder">
      <Button size="sm" class="!fixed z-panel !block truncate !rounded-full font-mono" :style="place" @click="emit('show')">{{
        short
      }}</Button>
    </Tooltip>
  </Teleport>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import Button from '@apackdev/ui/design/Button';
import Tooltip from '@apackdev/ui/design/Tooltip';
import { useUpperEdge } from './composables/useUpperEdge.ts';

/** The folder the thread's agent works in, at the corner of the box its messages are written in */
const props = defineProps<{ folder: string; anchor?: HTMLElement | null }>();
const emit = defineEmits<{ show: [] }>();

/** Its last three folders, which tell it from the others */
const short = computed(() => {
  const names = props.folder.split(/[\\/]/).filter(Boolean);
  return names.length > 3 ? `…/${names.slice(-3).join('/')}` : props.folder;
});

const edge = useUpperEdge(() => props.anchor);
const place = computed(() => {
  if (!edge.value) return undefined;
  const { top, left, right } = edge.value;
  return { top: `${top - 12}px`, right: `${window.innerWidth - right - 8}px`, maxWidth: `${(right - left) * 0.6}px` };
});
</script>
