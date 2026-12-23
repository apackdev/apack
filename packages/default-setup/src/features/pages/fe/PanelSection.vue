<template>
  <Disclosure v-model:open="isOpen" :label="label" heading>
    <template v-if="$slots.beside" #beside><slot name="beside" /></template>
    <slot />
  </Disclosure>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import Disclosure from '@apackdev/ui/design/Disclosure';
import { usePages } from './pages.ts';

/** A part of the panel, which stays as open as the person left it */
const props = withDefaults(
  defineProps<{
    label: string;
    /** What it goes by where the window keeps whether it is open */
    name: string;
    /** Whether it is open until the person closes it */
    opens?: boolean;
  }>(),
  { opens: true },
);

const { stored } = usePages();
const key = `section-${props.name}`;
const isOpen = ref((stored.get(key) ?? String(props.opens)) === 'true');
watch(isOpen, (now) => stored.set(key, String(now)));
</script>
