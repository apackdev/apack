<template>
  <FieldFrame v-bind="frame">
    <div class="flex min-w-0 items-center gap-1">
      <!-- Pressing it starts the recording. Getting the focus doesn't, so Tab moves past it and isn't recorded -->
      <button
        ref="button"
        v-bind="control"
        type="button"
        :aria-label="`${label}: ${isRecording ? asks : modelValue ? formatShortcut(modelValue) : NOT_SET}`"
        class="inline-flex h-7 min-w-32 items-center gap-2 rounded-md border bg-raised px-2 text-sm transition-colors duration-fast enabled:hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50"
        :class="isRecording ? 'border-accent text-accent ring-1 ring-accent' : fieldBorder(error)"
        @click="start"
        @blur="isRecording && stop()"
        @keydown="onKey"
      >
        <template v-if="isRecording">{{ asks }}</template>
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
import { formatShortcut, primaryModifierIsMeta, shortcutOf, worksControls, type Shortcut } from '@apackdev/sdk/utils/pure';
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
/** What it asks for while it records */
const asks = ref(RECORDING);
const self = Symbol('shortcut field');

function start() {
  if (isRecording.value) return;
  isRecording.value = true;
  asks.value = RECORDING;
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
  const shortcut = shortcutOf(event);
  // It goes on from here, which ends the recording as Escape does
  if (shortcut === 'tab' || shortcut === 'shift+tab') return;
  event.preventDefault();
  if (shortcut === 'escape') return stop();
  // A modifier alone is the beginning of one
  if (!shortcut || event.repeat) return;
  if (worksControls(shortcut)) {
    asks.value = `${formatShortcut(shortcut)} needs ${primaryModifierIsMeta() ? '⌘, ⌥ or ⌃' : 'Ctrl or Alt'}`;
    return;
  }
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
