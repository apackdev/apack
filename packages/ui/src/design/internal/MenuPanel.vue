<template>
  <DropdownMenuPortal>
    <DropdownMenuContent
      :class="MENU"
      :reference="reference"
      :side="side"
      :align="align"
      :side-offset="4"
      :collision-padding="8"
      loop
      :aria-label="label"
      @close-auto-focus="giveFocusBack"
    >
      <MenuEntries :key="opening" :items="items" @choose="chosen = $event">
        <template v-for="name in Object.keys($slots)" :key="name" #[name]><slot :name="name" /></template>
      </MenuEntries>
    </DropdownMenuContent>
  </DropdownMenuPortal>
</template>

<script setup lang="ts">
import { watch } from 'vue';
import { DropdownMenuContent, DropdownMenuPortal, type ReferenceElement } from 'reka-ui';
import { useTrackedMenuOpen } from '@apackdev/sdk/fe';
import { keepFocus } from '../../composables/keepFocus.ts';
import { MENU, type MenuAction, type MenuItem } from './menu-items.ts';
import MenuEntries from './MenuEntries.vue';
import type { Side } from './place-beside.ts';

/** The panel of a menu, whatever it was opened from: a button, or a place on the page */
const props = defineProps<{
  open: boolean;
  /** For one that is opened for another place while it is open: which time this is. Each has rows of its own, with nothing open beside them */
  opening?: number;
  items: readonly MenuItem[];
  side: Side;
  align: 'start' | 'center' | 'end';
  /** For a menu no button opened: where it stands, and its name */
  reference?: ReferenceElement;
  label?: string;
}>();

let chosen: MenuAction | undefined;
let goBack: (() => boolean) | undefined;

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    chosen = undefined;
    // Opened again as it closes, for another place on the page, it has yet to give the focus back
    goBack ??= keepFocus();
  },
  { immediate: true },
);

function giveFocusBack(event: Event) {
  event.preventDefault();
  // Once what was the menu is gone, which would keep the focus for itself until then
  setTimeout(() => {
    if (props.open) return;
    const { run } = chosen ?? {};
    chosen = undefined;
    goBack?.();
    goBack = undefined;
    run?.();
  });
}

useTrackedMenuOpen(() => props.open);
</script>
