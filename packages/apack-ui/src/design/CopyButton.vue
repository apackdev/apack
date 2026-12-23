<template>
  <IconButton
    :icon="copied ? Check : Copy"
    :label="copied ? 'Copied' : label"
    :tone="copied ? 'success' : 'neutral'"
    size="sm"
    :side="side"
    :disabled="text === ''"
    @click="copy"
  />
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { Check, Copy } from 'lucide-vue-next';
import { notify } from '@apackdev/sdk/fe';
import { announce } from '../composables/announce.ts';
import type { Side } from './internal/place-beside.ts';
import IconButton from './IconButton.vue';

const props = withDefaults(
  defineProps<{
    /** What it copies, or a function that writes it out once it is asked for */
    text: string | (() => string);
    /** What it does, when beside other buttons `Copy` doesn't say of what: `Copy the path` */
    label?: string;
    side?: Side;
  }>(),
  { label: 'Copy', side: 'top' },
);

/** How long it says that it has copied */
const SAID_MS = 2000;

const copied = ref(false);
let saying: ReturnType<typeof setTimeout> | undefined;

async function copy() {
  try {
    await navigator.clipboard.writeText(typeof props.text === 'function' ? props.text() : props.text);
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
