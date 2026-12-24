<template>
  <IconButton
    :icon="copied ? Check : Copy"
    :label="copied ? 'Copied' : label"
    :tone="copied ? 'success' : 'neutral'"
    :size="size"
    :side="side"
    :disabled="!text && !picture"
    @click="copy"
  />
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { Check, Copy } from 'lucide-vue-next';
import { notify } from '@apackdev/sdk/fe';
import { announce } from '../composables/announce.ts';
import { copyPicture } from '../utils/internal/picture.ts';
import type { ButtonSize } from './internal/button-classes.ts';
import type { Side } from './internal/place-beside.ts';
import IconButton from './IconButton.vue';

const props = withDefaults(
  defineProps<{
    /** What it copies, or a function that writes it out once it is asked for */
    text?: string | (() => string);
    /** The address of the picture it copies, in place of a text */
    picture?: string;
    /** What it does, when beside other buttons `Copy` doesn't say of what: `Copy the path` */
    label?: string;
    size?: ButtonSize;
    side?: Side;
  }>(),
  { label: 'Copy', size: 'sm', side: 'top' },
);

/** How long it says that it has copied */
const SAID_MS = 2000;

const copied = ref(false);
let saying: ReturnType<typeof setTimeout> | undefined;

async function copy() {
  const { text = '', picture } = props;
  try {
    if (picture) await copyPicture(picture);
    else await navigator.clipboard.writeText(typeof text === 'function' ? text() : text);
  } catch (error) {
    notify({ kind: 'error', title: "Couldn't copy", text: error instanceof Error ? error.message : undefined });
    return;
  }
  copied.value = true;
  announce('Copied');
  clearTimeout(saying);
  saying = setTimeout(() => (copied.value = false), SAID_MS);
}

onBeforeUnmount(() => clearTimeout(saying));

defineExpose({ copy });
</script>
