<template>
  <div
    ref="barRef"
    role="presentation"
    class="group relative z-panel flex shrink-0 items-center justify-center transition-colors duration-fast"
    :class="[
      isHorizontal ? 'h-full cursor-col-resize' : 'w-full cursor-row-resize',
      subtle ? (isHorizontal ? 'w-0' : 'h-[3px]') : isHorizontal ? 'w-1.5' : 'h-1.5',
      !subtle && (isDragging ? 'bg-selected' : 'bg-raised hover:bg-hover'),
    ]"
    @mousedown="startDrag"
    @contextmenu="onContextMenu"
    @focusin="measurePosition"
    @keydown="onKeydown"
  >
    <!-- The handle: a pill, or where it is subtle the whole edge, drawn while the pointer is on it -->
    <div
      role="separator"
      tabindex="0"
      :aria-label="label"
      :aria-orientation="isHorizontal ? 'vertical' : 'horizontal'"
      :aria-valuenow="percentBefore"
      class="transition-colors duration-fast"
      :class="
        subtle
          ? [
              'absolute',
              isHorizontal ? '-right-2 inset-y-0 left-0' : '-top-1 inset-x-0 bottom-0',
              isDragging ? 'bg-line-strong' : 'group-hover:bg-line-strong',
            ]
          : ['rounded-full bg-fg-subtle', isHorizontal ? 'h-8 w-px' : 'h-px w-8']
      "
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, nextTick, onUnmounted } from 'vue';

/** The edge between two parts of a page, which moves it as it is dragged, or by the arrows */
const { orientation } = defineProps<{
  /** How the parts stand: `horizontal` is beside each other, and `vertical` one over the other */
  orientation: 'horizontal' | 'vertical';
  /** What it does: `Resize the list` */
  label: string;
  /** Takes no room of its own, and is seen while the pointer is on it */
  subtle?: boolean;
}>();

const emit = defineEmits<{
  /** By how many pixels, which are fewer than none to the left and up */
  'resize': [by: number];
  /** It was pressed, and not dragged */
  'click': [];
  'right-click': [];
}>();

const isHorizontal = computed(() => orientation === 'horizontal');

const barRef = ref<HTMLElement>();
// How much of the space it divides is before it
const percentBefore = ref<number>();

const measurePosition = () => {
  const { previousElementSibling: before, parentElement: whole } = barRef.value!;
  const sizeOf = (element: Element | null) => element?.getBoundingClientRect()[isHorizontal.value ? 'width' : 'height'] ?? 0;
  percentBefore.value = sizeOf(whole) > 0 ? Math.round((sizeOf(before) / sizeOf(whole)) * 100) : 0;
};

const KEYBOARD_STEP = 16;

// An arrow moves the bar a step, and Enter does what a click on it does
const onKeydown = async (e: KeyboardEvent) => {
  const [back, forward] = isHorizontal.value ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
  if (e.key === back) emit('resize', -KEYBOARD_STEP);
  else if (e.key === forward) emit('resize', KEYBOARD_STEP);
  else if (e.key === 'Enter') emit('click');
  else return;
  e.preventDefault();
  await nextTick();
  if (barRef.value) measurePosition();
};

const DRAG_THRESHOLD = 3;

const isDragging = ref(false);
let startPosition = 0;
let startX = 0;
let startY = 0;
let clickIntent = true;

const startDrag = (e: MouseEvent) => {
  if (e.button !== 0) return;
  e.preventDefault();

  clickIntent = true;
  startX = e.clientX;
  startY = e.clientY;
  startPosition = isHorizontal.value ? e.clientX : e.clientY;

  document.addEventListener('mousemove', handleDrag);
  document.addEventListener('mouseup', stopDrag);
  document.body.style.cursor = isHorizontal.value ? 'col-resize' : 'row-resize';
  document.body.style.userSelect = 'none';
};

const handleDrag = (e: MouseEvent) => {
  const dx = Math.abs(e.clientX - startX);
  const dy = Math.abs(e.clientY - startY);

  if (clickIntent && dx < DRAG_THRESHOLD && dy < DRAG_THRESHOLD) return;

  if (clickIntent) {
    clickIntent = false;
    isDragging.value = true;
  }

  const currentPosition = isHorizontal.value ? e.clientX : e.clientY;
  const delta = currentPosition - startPosition;

  emit('resize', delta);
  startPosition = currentPosition;
};

const stopDrag = () => {
  document.removeEventListener('mousemove', handleDrag);
  document.removeEventListener('mouseup', stopDrag);
  document.body.style.cursor = '';
  document.body.style.userSelect = '';

  if (clickIntent) {
    emit('click');
  }

  clickIntent = false;
  isDragging.value = false;
};

const onContextMenu = (e: MouseEvent) => {
  e.preventDefault();
  emit('right-click');
};

onUnmounted(() => {
  document.removeEventListener('mousemove', handleDrag);
  document.removeEventListener('mouseup', stopDrag);
});
</script>
