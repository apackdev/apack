<template>
  <!-- vue-arrange lifts a row by what has `data-handle`, and only by a press on that very element -->
  <button
    type="button"
    data-handle
    class="inline-flex shrink-0 cursor-grab items-center justify-center rounded text-fg-subtle hover:text-fg"
    :aria-label="`Move ${name}`"
    :aria-keyshortcuts="shortcuts"
    :title="`Drag to reorder, or press ${formatShortcut('alt+up')} or ${formatShortcut('alt+down')}`"
    @click.stop
    @keydown="onMoveKey($event, 0)"
  >
    <GripVertical :size="size" class="pointer-events-none" />
  </button>
</template>

<script setup lang="ts">
import { GripVertical } from 'lucide-vue-next';
import { formatShortcut } from '@apackdev/sdk/utils/pure';
import { useMoveKeys } from '../composables/useMoveKeys.ts';

const props = withDefaults(
  defineProps<{
    /** What the row is called, for a screen reader */
    name: string;
    /** The row's place in its list, and how many the list has */
    index: number;
    count: number;
    size?: number;
  }>(),
  { size: 12 },
);

const emit = defineEmits<{
  /** The row was moved from the keyboard. A drag is the list's own event */
  (e: 'move', from: number, to: number): void;
}>();

function step(by: number) {
  const to = props.index + by;
  if (to < 0 || to >= props.count) return false;
  emit('move', props.index, to);
}

const { onMoveKey, shortcuts } = useMoveKeys({
  moves: { ArrowUp: () => step(-1), ArrowDown: () => step(1) },
  placeOf: () => `${props.index + 1} of ${props.count}`,
  nameOf: () => props.name,
});
</script>
