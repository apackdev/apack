<template>
  <DropdownMenuRoot v-model:open="isOpen">
    <DropdownMenuTrigger as-child :disabled="disabled"><slot /></DropdownMenuTrigger>
    <MenuPanel :open="isOpen" :items="shown" :side="side" :align="align">
      <template v-for="name in rows" :key="name" #[name]><slot :name="name" /></template>
    </MenuPanel>
  </DropdownMenuRoot>
</template>

<script lang="ts">
export type { MenuAction, MenuItem } from './internal/menu-items.ts';
</script>

<script setup lang="ts">
import { computed, useSlots } from 'vue';
import { DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui';
import type { MenuItem } from './internal/menu-items.ts';
import MenuPanel from './internal/MenuPanel.vue';
import type { Side } from './internal/place-beside.ts';
import { useHeld } from './internal/use-held.ts';

const props = withDefaults(
  defineProps<{
    /** What it offers, or a function that says so, called when it opens */
    items: readonly MenuItem[] | (() => readonly MenuItem[]);
    /** Whether it is open, for whoever has to know or say so; left out, its button alone opens and closes it */
    open?: boolean;
    side?: Side;
    align?: 'start' | 'center' | 'end';
    disabled?: boolean;
  }>(),
  { open: undefined, side: 'bottom', align: 'start' },
);

const emit = defineEmits<{ 'update:open': [open: boolean] }>();

defineSlots<{
  /** The one button that opens it */
  default(): unknown;
  /** A row of `items` that names its slot */
  [row: string]: (() => unknown) | undefined;
}>();

const slots = useSlots();
const rows = computed(() => Object.keys(slots).filter((name) => name !== 'default'));

const isOpen = useHeld(
  () => props.open,
  (open) => emit('update:open', open),
  false,
);

const shown = computed(() => {
  if (!isOpen.value) return [];
  return typeof props.items === 'function' ? props.items() : props.items;
});
</script>
