<template>
  <Teleport to="body">
    <!-- Not read out: whatever it is about carries the same words itself -->
    <div
      ref="bubble"
      role="tooltip"
      aria-hidden="true"
      class="pointer-events-none fixed z-popover flex max-w-xs items-center gap-2 rounded-md border bg-overlay px-2 py-1 text-xs shadow-popover"
      :class="isProblem ? 'border-danger/50 text-danger' : 'border-line-strong text-fg'"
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

const props = defineProps<{
  anchor: Element;
  text: string;
  side: Side;
  shortcut?: Shortcut;
  /** It says what is wrong with a field, and begins where that does */
  isProblem?: boolean;
}>();

const bubble = useTemplateRef<HTMLElement>('bubble');
const place = ref({ left: 0, top: 0 });

// Before it is painted, so it is never seen anywhere else
onMounted(() => {
  if (!bubble.value) return;
  const { width, height } = bubble.value.getBoundingClientRect();
  const view = { width: window.innerWidth, height: window.innerHeight };
  const align = props.isProblem ? 'start' : 'center';
  place.value = placeBeside(props.anchor.getBoundingClientRect(), { width, height }, props.side, view, align);
});
</script>
