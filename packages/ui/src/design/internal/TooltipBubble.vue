<template>
  <Teleport to="body">
    <!-- Not read out: whatever it is about carries the same words itself -->
    <div
      ref="bubble"
      role="tooltip"
      aria-hidden="true"
      class="pointer-events-none fixed z-popover flex max-w-xs items-center gap-2 rounded-md border border-line-strong bg-overlay px-2 py-1 text-xs text-fg shadow-popover"
      :style="{ left: `${place.left}px`, top: `${place.top}px` }"
    >
      <span class="min-w-0 whitespace-pre-line break-words">{{ text }}</span>
      <Kbd v-if="shortcut" :shortcut="shortcut" />
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { onMounted, ref, useTemplateRef } from 'vue';
import type { Shortcut } from '@apackdev/sdk/utils/pure';
import Kbd from '../Kbd.vue';
import { placeBeside, type Side } from './place-beside.ts';

const props = defineProps<{ anchor: Element; text: string; side: Side; shortcut?: Shortcut }>();

const bubble = useTemplateRef<HTMLElement>('bubble');
const place = ref({ left: 0, top: 0 });

// Before it is painted, so it is never seen anywhere else
onMounted(() => {
  if (!bubble.value) return;
  const { width, height } = bubble.value.getBoundingClientRect();
  const view = { width: window.innerWidth, height: window.innerHeight };
  place.value = placeBeside(props.anchor.getBoundingClientRect(), { width, height }, props.side, view);
});
</script>
