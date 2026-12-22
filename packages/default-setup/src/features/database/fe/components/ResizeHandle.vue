<template>
  <!-- The separator inside takes the focus and the drag; what holds them reads the pointer and the keys -->
  <div
    role="presentation"
    class="absolute group"
    :class="orientation === 'vertical' ? 'top-0 right-0 w-1 h-full cursor-col-resize' : 'bottom-0 left-0 right-0 h-1 cursor-row-resize'"
    @mousedown="$emit('start', $event)"
    @keydown="handleKeydown"
  >
    <div
      role="separator"
      tabindex="0"
      class="absolute"
      :class="orientation === 'vertical' ? 'inset-y-0 right-0 w-4 -mr-2' : 'inset-x-0 bottom-0 h-4 -mb-2'"
      :aria-label="label"
      :aria-orientation="orientation"
      :aria-valuenow="Math.round(value)"
      :aria-valuemin="min"
      :aria-valuemax="max"
    />
  </div>
</template>

<script setup lang="ts">
const props = defineProps<{
  label: string;
  /** Vertical is the line between two panels side by side, moved left and right */
  orientation: 'vertical' | 'horizontal';
  value: number;
  min: number;
  max: number;
  /** How far one press of an arrow key moves it */
  step: number;
}>();

const emit = defineEmits<{
  /** A drag began; the panel's owner follows the pointer */
  start: [event: MouseEvent];
  'update:value': [value: number];
}>();

function handleKeydown(event: KeyboardEvent) {
  const [smaller, larger] = props.orientation === 'vertical' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
  const moved = {
    [smaller]: props.value - props.step,
    [larger]: props.value + props.step,
    Home: props.min,
    End: props.max,
  }[event.key];
  if (moved === undefined) return;

  event.preventDefault();
  emit('update:value', Math.max(props.min, Math.min(props.max, moved)));
}
</script>
