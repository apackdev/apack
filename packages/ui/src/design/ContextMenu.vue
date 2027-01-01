<template>
  <DropdownMenuRoot v-model:open="isOpen">
    <!-- The page takes no pointer while a menu is open, but here a second right click asks for the menu of another place.
      Nothing else says that there is a menu, so a script that looks for them goes by "data-context-menu" -->
    <Slot
      v-bind="$attrs"
      :data-context-menu="disabled ? undefined : ''"
      :style="isOpen ? { pointerEvents: 'auto' } : undefined"
      @contextmenu="ask"
      ><slot
    /></Slot>
    <MenuPanel :open="isOpen" :opening="openings" :items="shown" side="right" align="start" :reference="place" :label="label">
      <template v-for="name in rows" :key="name" #[name]><slot :name="name" /></template>
    </MenuPanel>
  </DropdownMenuRoot>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, useSlots, watch } from 'vue';
import { DropdownMenuRoot, Slot } from 'reka-ui';
import type { MenuItem } from './internal/menu-items.ts';
import MenuPanel from './internal/MenuPanel.vue';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /**
     * What it offers, or a function that says so for the element that was clicked, so that one menu serves a whole list.
     * That one is asked once, as the menu opens. With nothing to offer it doesn't open.
     */
    items: readonly MenuItem[] | ((clicked: Element) => readonly MenuItem[]);
    /** What it is about, for a screen reader */
    label?: string;
    disabled?: boolean;
  }>(),
  { label: 'Actions' },
);

const emit = defineEmits<{ /** Opened, on this element */ open: [clicked: Element]; close: [] }>();

defineSlots<{
  /** The one element it is the menu of */
  default(): unknown;
  /** A row of `items` that names its slot */
  [row: string]: (() => unknown) | undefined;
}>();

const slots = useSlots();
const rows = computed(() => Object.keys(slots).filter((name) => name !== 'default'));

const isOpen = ref(false);
/** How often it was opened */
const openings = ref(0);
const pointer = shallowRef({ x: 0, y: 0 });
const place = computed(() => {
  const { x, y } = pointer.value;
  return { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) };
});

const itemsFor = (element: Element) => (typeof props.items === 'function' ? props.items(element) : props.items);
/**
 * What it offered for the element it was opened on, and offers until it closes. The list around that goes on changing, and
 * whoever finds a row by its place in it would offer "Delete" for the one that has the place now.
 */
const offered = shallowRef<readonly MenuItem[]>([]);
const shown = computed(() => {
  if (!isOpen.value) return [];
  return typeof props.items === 'function' ? offered.value : props.items;
});

/**
 * Text being edited keeps the system's menu, which cuts and pastes it. What is only pressed or pulled holds none, and neither
 * does a field nobody sees, which takes the keys for what is drawn beside it: a terminal's
 */
const TEXT = 'textarea, [contenteditable="true"], input:not([type="checkbox"], [type="radio"], [type="range"])';
function isText(element: Element): boolean {
  const field = element.closest(TEXT);
  return field !== null && getComputedStyle(field).opacity !== '0';
}

function open(element: Element, items: readonly MenuItem[], x: number, y: number) {
  offered.value = items;
  pointer.value = { x, y };
  openings.value += 1;
  isOpen.value = true;
  emit('open', element);
}

function ask(event: MouseEvent) {
  const element = event.target as Element;
  // Answered already, by a menu inside this one's element
  if (props.disabled || event.defaultPrevented || isText(element)) return;
  const items = itemsFor(element);
  if (items.length === 0) return;
  event.preventDefault();
  open(element, items, event.clientX, event.clientY);
}

watch(isOpen, (open) => {
  if (!open) emit('close');
});

defineExpose({
  /** Opens the menu of an element under it, for a button that offers the same */
  openOn(element: Element) {
    const { left, bottom } = element.getBoundingClientRect();
    open(element, itemsFor(element), left, bottom);
  },
  close() {
    isOpen.value = false;
  },
});
</script>
