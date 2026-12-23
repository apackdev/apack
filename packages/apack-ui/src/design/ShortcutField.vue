<template>
  <FieldFrame v-bind="frame">
    <div class="flex min-w-0 items-center gap-1">
      <!-- Pressing it starts the recording. Getting the focus doesn't, so Tab moves past it and isn't recorded -->
      <button
        ref="button"
        v-bind="control"
        type="button"
        :aria-label="`${label}: ${isRecording ? RECORDING : modelValue ? formatShortcut(modelValue) : NOT_SET}`"
        class="inline-flex h-7 min-w-32 items-center gap-2 rounded-md border bg-raised px-2 text-sm transition-colors duration-fast enabled:hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50"
        :class="isRecording ? 'border-accent text-accent ring-1 ring-accent' : fieldBorder(error)"
        @click="start"
        @blur="isRecording && stop()"
        @keydown="onKey"
      >
        <template v-if="isRecording">{{ RECORDING }}</template>
        <Kbd v-else-if="modelValue" :shortcut="modelValue" />
        <span v-else class="text-fg-subtle">{{ NOT_SET }}</span>
      </button>
      <IconButton v-if="clearable && modelValue" :icon="X" :label="`Clear ${label}`" :disabled="disabled" @click="clear" />
    </div>
  </FieldFrame>
</template>

<script lang="ts">
const RECORDING = 'Press the keys…';
const NOT_SET = 'Not set';

/** How long the window's own shortcuts stay off after a recording, for the keys of it to be let go */
const LET_GO_MS = 100;

/** The field of this window that records, which there is one of: pressing another starts that one */
let recorder: symbol | undefined;
</script>

<script setup lang="ts">
import { onBeforeUnmount, ref, useTemplateRef } from 'vue';
import { X } from 'lucide-vue-next';
import { useShell } from '@apackdev/sdk/fe';
import { formatShortcut, shortcutOf, type Shortcut } from '@apackdev/sdk/utils/pure';
import IconButton from './IconButton.vue';
import FieldFrame from './internal/FieldFrame.vue';
import { fieldBorder, useField, type FieldProps } from './internal/use-field.ts';
import Kbd from './Kbd.vue';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<
    FieldProps & {
      modelValue: Shortcut | null | undefined;
      /** Whether there may be none, which a button beside it makes it */
      clearable?: boolean;
    }
  >(),
  { clearable: true },
);
const emit = defineEmits<{ 'update:modelValue': [shortcut: Shortcut | null] }>();

const { frame, control } = useField(props);
const button = useTemplateRef<HTMLButtonElement>('button');
const focus = () => button.value?.focus();
const shell = useShell();

const isRecording = ref(false);
const self = Symbol('shortcut field');

function start() {
  if (isRecording.value) return;
  isRecording.value = true;
  recorder = self;
  shell.startHotkeyRecording();
}

function stop() {
  isRecording.value = false;
  // Another field may have begun meanwhile, whose keys the window's shortcuts would answer
  setTimeout(() => {
    if (recorder !== self || isRecording.value) return;
    recorder = undefined;
    shell.endHotkeyRecording();
  }, LET_GO_MS);
}

function onKey(event: KeyboardEvent) {
  if (!isRecording.value) {
    // An Enter that was recorded and is still held down would start it over
    if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
    return;
  }
  event.preventDefault();
  // A modifier alone is the beginning of one
  const shortcut = event.repeat ? undefined : shortcutOf(event);
  if (!shortcut) return;
  stop();
  emit('update:modelValue', shortcut);
}

function clear() {
  emit('update:modelValue', null);
  // The button that was pressed goes away with the shortcut
  focus();
}

onBeforeUnmount(() => isRecording.value && stop());

defineExpose({ focus });
</script>
