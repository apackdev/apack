<template>
  <div class="flex items-center gap-3" :class="containerClass">
    <button
      :id="id"
      type="button"
      class="relative flex-1 flex items-center px-3 py-2 bg-neutral-800 border rounded-lg text-sm cursor-pointer transition-all min-w-0"
      :class="[isRecording ? 'border-blue-500/50 ring-2 ring-blue-500/20' : 'border-neutral-700/50 hover:border-neutral-600', inputClass]"
      :title="tooltipValue"
      :aria-label="`${label ?? 'Shortcut'}: ${isRecording ? recordingPlaceholder : tooltipValue || emptyText}`"
      @click="startRecording"
      @blur="stopRecording"
      @keydown="recordKeyPress"
    >
      <!-- Label on the left -->
      <span v-if="label" class="text-neutral-400 text-xs uppercase tracking-wider truncate mr-3 min-w-0">
        {{ label }}
      </span>

      <!-- Global badge if applicable -->
      <span
        v-if="modelValue?.global && !isRecording"
        class="ml-auto mr-2 px-2 py-0.5 text-xs font-medium bg-blue-500/20 text-blue-400 rounded-md"
      >
        Global
      </span>

      <!-- Hotkey value on the right -->
      <span
        class="font-mono flex-shrink-0 whitespace-nowrap"
        :class="[
          isRecording ? 'text-blue-400' : isEmpty ? 'text-neutral-500' : 'text-white',
          modelValue?.global && !isRecording ? '' : 'ml-auto',
        ]"
      >
        {{ displayValue }}
      </span>

      <!-- Keyboard icon -->
      <Keyboard v-if="!isRecording && showIcon && isEmpty" class="ml-2 w-4 h-4 text-neutral-500" />
    </button>
    <button
      type="button"
      v-if="modelValue && showResetButton && !isEmpty"
      @click="resetShortcut"
      class="px-3 py-2 bg-neutral-800 border border-neutral-700/50 rounded-lg text-neutral-400 hover:text-neutral-300 hover:border-neutral-500 transition-all"
      :title="resetButtonTitle"
    >
      <Eraser class="w-4 h-4" />
    </button>
  </div>
</template>

<script lang="ts">
/** The input of this window that is recording, which there is one of: pressing another starts that one */
let recordingInput: symbol | undefined;
</script>

<script setup lang="ts">
import { ref, computed } from 'vue';
import { Keyboard, Eraser } from 'lucide-vue-next';
import { useShell } from '@apackdev/sdk/fe';
import type { KeyboardShortcut } from '@apackdev/sdk/types';

const shell = useShell();

const props = withDefaults(
  defineProps<{
    modelValue?: KeyboardShortcut | null;
    id?: string;
    label?: string;
    placeholder?: string;
    recordingPlaceholder?: string;
    emptyText?: string;
    showIcon?: boolean;
    showResetButton?: boolean;
    resetButtonTitle?: string;
    containerClass?: string;
    inputClass?: string;
    multiArrowSupport?: boolean;
    multiArrowTimeout?: number;
  }>(),
  {
    placeholder: 'Click to set shortcut',
    recordingPlaceholder: 'Press keys...',
    emptyText: 'Not set',
    showIcon: true,
    showResetButton: true,
    resetButtonTitle: 'Clear shortcut',
    containerClass: '',
    inputClass: '',
    multiArrowSupport: true,
    multiArrowTimeout: 500,
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: KeyboardShortcut | null];
  'change': [value: KeyboardShortcut | null];
  'recording-start': [];
  'recording-end': [];
}>();

const isRecording = ref(false);
const self = Symbol('shortcut input');
const pressedKeys = ref<Set<string>>(new Set());
let recordingTimeout: NodeJS.Timeout | null = null;

// Check if shortcut is empty
const isEmpty = computed(() => {
  return !props.modelValue || !props.modelValue.key;
});

// Format shortcut for display
const displayValue = computed(() => {
  if (isRecording.value) return props.recordingPlaceholder;
  if (isEmpty.value) return props.emptyText;

  const shortcut = props.modelValue!;
  const parts: string[] = [];

  // Add modifiers in consistent order
  if (shortcut.modifiers.includes('cmd')) parts.push('⌘');
  if (shortcut.modifiers.includes('ctrl')) parts.push('⌃');
  if (shortcut.modifiers.includes('option') || shortcut.modifiers.includes('alt')) parts.push('⌥');
  if (shortcut.modifiers.includes('shift')) parts.push('⇧');

  // Format the key
  const keyDisplay = formatKey(shortcut.key);
  if (keyDisplay) parts.push(keyDisplay);

  return parts.length > 0 ? parts.join(' ') : props.emptyText;
});

// Format shortcut for tooltip (plain text)
const tooltipValue = computed(() => {
  if (isEmpty.value) return '';

  const shortcut = props.modelValue!;
  const parts: string[] = [];

  // Add modifiers in consistent order with plain text names
  if (shortcut.modifiers.includes('cmd')) parts.push('Command');
  if (shortcut.modifiers.includes('ctrl')) parts.push('Control');
  if (shortcut.modifiers.includes('option') || shortcut.modifiers.includes('alt')) parts.push('Option/Alt');
  if (shortcut.modifiers.includes('shift')) parts.push('Shift');

  // Format the key in plain text
  const keyDisplay = formatKeyPlainText(shortcut.key);
  if (keyDisplay) parts.push(keyDisplay);

  return parts.length > 0 ? parts.join(' + ') : '';
});

// Format key for plain text tooltip
const formatKeyPlainText = (key: string): string => {
  const keyMap: Record<string, string> = {
    'ArrowLeft': 'Left Arrow',
    'ArrowRight': 'Right Arrow',
    'ArrowUp': 'Up Arrow',
    'ArrowDown': 'Down Arrow',
    'Enter': 'Enter',
    'Tab': 'Tab',
    ' ': 'Space',
    'Escape': 'Escape',
    'Backspace': 'Backspace',
    'Delete': 'Delete',
    'PageUp': 'Page Up',
    'PageDown': 'Page Down',
    'Home': 'Home',
    'End': 'End',
  };

  // Handle combined arrow keys
  if (key.includes('+')) {
    const keys = key.split('+');
    const formattedKeys = keys.map((k) => keyMap[k] || k.toUpperCase());
    return formattedKeys.join(' + ');
  }

  return keyMap[key] || key.toUpperCase();
};

// Format key for display
const formatKey = (key: string): string => {
  const keyMap: Record<string, string> = {
    'ArrowLeft': '←',
    'ArrowRight': '→',
    'ArrowUp': '↑',
    'ArrowDown': '↓',
    'Enter': '⏎',
    'Tab': '⇥',
    ' ': 'Space',
    'Escape': 'Esc',
    'Backspace': '⌫',
    'Delete': '⌦',
    'PageUp': 'PgUp',
    'PageDown': 'PgDn',
    'Home': 'Home',
    'End': 'End',
  };

  // Handle combined arrow keys (e.g., "ArrowUp+ArrowDown")
  if (key.includes('+')) {
    const keys = key.split('+');
    const formattedKeys = keys.map((k) => keyMap[k] || k.toUpperCase());
    return formattedKeys.join(' ');
  }

  return keyMap[key] || key.toUpperCase();
};

// Pressing the button starts recording; focusing it doesn't, so Tab moves past it instead of becoming the shortcut
const startRecording = () => {
  if (isRecording.value) return;
  isRecording.value = true;
  pressedKeys.value.clear();
  // Notify application state to disable global hotkeys
  recordingInput = self;
  shell.startHotkeyRecording();
  emit('recording-start');
};

/** Turns the global hotkeys on again, unless another input has begun to record since, which they would answer the keys of */
const endRecording = () => {
  if (recordingInput === self) {
    recordingInput = undefined;
    shell.endHotkeyRecording();
  }
  emit('recording-end');
};

// Stop recording when the button loses focus
const stopRecording = () => {
  setTimeout(() => {
    isRecording.value = false;
    pressedKeys.value.clear();
    if (recordingTimeout) {
      clearTimeout(recordingTimeout);
      recordingTimeout = null;
    }
    endRecording();
  }, 100);
};

// Record key press
const recordKeyPress = (event: KeyboardEvent) => {
  if (!isRecording.value) return;
  event.preventDefault();
  // The Enter that started the recording, still held down
  if (event.repeat) return;

  // Collect modifiers
  const modifiers: string[] = [];
  if (event.metaKey) modifiers.push('cmd');
  if (event.ctrlKey && !event.metaKey) modifiers.push('ctrl');
  if (event.altKey) modifiers.push('option');
  if (event.shiftKey) modifiers.push('shift');

  // Don't record modifier keys alone
  const isModifierKey = ['Meta', 'Control', 'Alt', 'Shift'].includes(event.key);
  if (isModifierKey) return;

  // Handle arrow keys with multi-key support
  const isArrowKey = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key);

  if (isArrowKey && props.multiArrowSupport) {
    // Add to pressed keys set
    pressedKeys.value.add(event.key);

    // Clear existing timeout
    if (recordingTimeout) clearTimeout(recordingTimeout);

    // Wait for more arrow keys
    recordingTimeout = setTimeout(() => {
      // Combine all arrow keys
      const arrowKeys = Array.from(pressedKeys.value).sort();
      const combinedKey = arrowKeys.length > 1 ? arrowKeys.join('+') : arrowKeys[0];

      // Emit the shortcut (preserve global flag if it exists)
      const shortcut: KeyboardShortcut = {
        modifiers,
        key: combinedKey,
        ...(props.modelValue?.global && { global: props.modelValue.global }),
      };
      emit('update:modelValue', shortcut);
      emit('change', shortcut);

      // Stop recording
      pressedKeys.value.clear();
      isRecording.value = false;

      endRecording();

      (event.target as HTMLElement).blur();
    }, props.multiArrowTimeout);
  } else {
    // For non-arrow keys or when multi-arrow is disabled, save immediately
    const shortcut: KeyboardShortcut = {
      modifiers,
      key: event.key,
      ...(props.modelValue?.global && { global: props.modelValue.global }),
    };
    emit('update:modelValue', shortcut);
    emit('change', shortcut);

    // Stop recording
    pressedKeys.value.clear();
    isRecording.value = false;
    (event.target as HTMLElement).blur();
  }
};

// Reset shortcut
const resetShortcut = () => {
  emit('update:modelValue', null);
  emit('change', null);
};
</script>
