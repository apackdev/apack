<template>
  <div class="overflow-hidden rounded-lg border border-line bg-surface">
    <Disclosure v-model:open="open" :label="label" :icon="icon" :busy="busy">
      <template v-if="$slots.about" #about><slot name="about" /></template>
      <div ref="body" class="max-h-80 overflow-y-auto border-t border-line" @scroll="isAtEnd = endIsShown()"><slot /></div>
    </Disclosure>
    <slot name="after" />
  </div>
</template>

<script setup lang="ts">
import { useTemplateRef, watch, type Component } from 'vue';
import Disclosure from '@apackdev/ui/design/Disclosure';

/** What an agent did or thought, under one line that says so */
const props = defineProps<{
  label: string;
  icon: Component;
  busy: boolean;
  /** What grows in it. Its end is kept in view, until the person scrolls away from there */
  follows?: unknown;
}>();

const open = defineModel<boolean>('open', { required: true });

defineSlots<{
  default(): unknown;
  /** At the end of the line */
  about?(): unknown;
  /** Under everything, also while it is closed */
  after?(): unknown;
}>();

const body = useTemplateRef<HTMLElement>('body');
let isAtEnd = true;

function endIsShown(): boolean {
  const element = body.value;
  return !element || element.scrollHeight - element.scrollTop - element.clientHeight < 8;
}

watch(open, () => (isAtEnd = true));
watch(
  [open, () => props.follows],
  () => {
    if (props.follows !== undefined && isAtEnd && body.value) body.value.scrollTop = body.value.scrollHeight;
  },
  { flush: 'post', immediate: true },
);
</script>
