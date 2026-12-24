<template>
  <!-- It only listens to what is dragged over its rows -->
  <div role="presentation" @dragover="moveOver" @drop.prevent="drop">
    <ul v-bind="$attrs" ref="list" class="m-0 flex list-none flex-col p-0">
      <li v-for="(item, index) in shown" :key="keyOf(item)" :class="item === dragged && 'opacity-40'">
        <slot
          :item="item"
          :index="index"
          :handle="{
            'name': nameOf(item, index),
            index,
            'count': shown.length,
            'draggable': true,
            'onMove': (from: number, to: number) => emit('reorder', moved(items, from, to)),
            'onDragstart': (event: DragEvent) => lift(event, item),
            'onDragend': () => (dragged = undefined),
          }"
        />
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts" generic="Item extends object">
import { computed, shallowRef, useTemplateRef } from 'vue';
import { moved } from '../composables/useMoveKeys.ts';

defineOptions({ inheritAttrs: false });

const props = defineProps<{
  /** In their order. Each is known by the object it is, so one that is changed in place keeps the focus that is in it */
  items: readonly Item[];
  /** What one is called, for a screen reader */
  nameOf: (item: Item, index: number) => string;
}>();

const emit = defineEmits<{ /** Put in another order, by dragging one or from the keyboard */ reorder: [items: Item[]] }>();

defineSlots<{
  /** One item, with its handle in it: `<ReorderHandle v-bind="handle" />` */
  default?(scope: { item: Item; index: number; handle: Record<string, unknown> & { name: string; index: number; count: number } }): unknown;
}>();

const list = useTemplateRef<HTMLElement>('list');

const keys = new WeakMap<Item, number>();
let lastKey = 0;
function keyOf(item: Item): number {
  if (!keys.has(item)) keys.set(item, ++lastKey);
  return keys.get(item)!;
}

/** The item under way, and the order it has made so far, which counts once it is let go here */
const dragged = shallowRef<Item>();
const order = shallowRef<Item[]>([]);
const shown = computed((): readonly Item[] => (dragged.value ? order.value : props.items));

function lift(event: DragEvent, item: Item) {
  const row = (event.currentTarget as HTMLElement).closest('li')!;
  const { left, top } = row.getBoundingClientRect();
  event.dataTransfer?.setDragImage(row, event.clientX - left, event.clientY - top);
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  order.value = [...props.items];
  dragged.value = item;
}

function moveOver(event: DragEvent) {
  if (!dragged.value) return;
  event.preventDefault();
  const rows = Array.from(list.value!.children);
  const [from, to] = [order.value.indexOf(dragged.value), rows.findIndex((row) => row.contains(event.target as Node))];
  if (to < 0 || to === from) return;
  const { top, height } = rows[to].getBoundingClientRect();
  // From its middle on, or a small one would change places with a big one for as long as it is over it
  const isPast = to > from ? event.clientY > top + height / 2 : event.clientY < top + height / 2;
  if (isPast) order.value = moved(order.value, from, to);
}

function drop() {
  if (dragged.value && order.value.some((item, index) => item !== props.items[index])) emit('reorder', order.value);
  dragged.value = undefined;
}
</script>
