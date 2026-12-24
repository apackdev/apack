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
    <MenuPanel :open="isOpen" :items="shown" side="right" align="start" :reference="place" :label="label">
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
     * With nothing to offer it doesn't open.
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
const clicked = shallowRef<Element>();
const pointer = shallowRef({ x: 0, y: 0 });
const place = computed(() => {
  const { x, y } = pointer.value;
  return { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) };
});

const itemsFor = (element: Element) => (typeof props.items === 'function' ? props.items(element) : props.items);
const shown = computed(() => (isOpen.value && clicked.value ? itemsFor(clicked.value) : []));

/** Text being edited keeps the system's menu, which cuts and pastes it. What is only pressed or pulled holds none */
const TEXT = 'textarea, [contenteditable="true"], input:not([type="checkbox"], [type="radio"], [type="range"])';
const isText = (element: Element) => element.closest(TEXT) !== null;

function ask(event: MouseEvent) {
  const element = event.target as Element;
  // Answered already, by a menu inside this one's element
  if (props.disabled || event.defaultPrevented || isText(element) || itemsFor(element).length === 0) return;
  event.preventDefault();
  clicked.value = element;
  pointer.value = { x: event.clientX, y: event.clientY };
  isOpen.value = true;
  emit('open', element);
}

watch(isOpen, (open) => {
  if (!open) emit('close');
});

defineExpose({
  /** Opens the menu of an element under it, for a button that offers the same */
  openOn(element: Element) {
    const { left, bottom } = element.getBoundingClientRect();
    clicked.value = element;
    pointer.value = { x: left, y: bottom };
    isOpen.value = true;
    emit('open', element);
  },
  close() {
    isOpen.value = false;
  },
});
</script>
