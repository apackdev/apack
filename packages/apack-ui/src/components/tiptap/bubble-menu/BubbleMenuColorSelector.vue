<template>
  <div class="relative" ref="wrapperRef">
    <button
      type="button"
      class="flex items-center gap-1 px-2 py-1 text-sm hover:bg-neutral-700 rounded transition-colors"
      :style="{ color: currentColor }"
      aria-label="Text and background color"
      :aria-expanded="open"
      @click="open = !open"
    >
      <span class="font-semibold text-base leading-none">A</span>
      <ChevronDown :size="12" class="text-neutral-500" />
    </button>

    <div
      v-if="open"
      class="absolute right-0 top-full mt-1 w-48 py-2 bg-neutral-800 border border-neutral-700 rounded-lg shadow-lg z-50 animation-bubble-in"
    >
      <!-- Text color section -->
      <div class="px-3 mb-1 text-xs font-medium text-neutral-500 uppercase tracking-wide">Color</div>
      <div class="flex flex-wrap gap-1 px-3 pb-2">
        <button
          v-for="c in textColors"
          :key="'c-' + c.name"
          type="button"
          class="w-6 h-6 rounded-full border border-neutral-600 hover:border-neutral-400 transition-colors flex items-center justify-center"
          :style="{ backgroundColor: c.value === null ? 'transparent' : c.value }"
          :title="c.name"
          :aria-label="`${c.name} text`"
          :aria-pressed="isActiveColor(c.value)"
          @click="setTextColor(c.value)"
        >
          <Check v-if="isActiveColor(c.value)" :size="12" class="text-white drop-shadow-sm" />
          <span v-if="c.value === null" class="text-[10px] text-neutral-400">✕</span>
        </button>
      </div>

      <!-- Highlight section -->
      <div class="px-3 mb-1 text-xs font-medium text-neutral-500 uppercase tracking-wide">Background</div>
      <div class="flex flex-wrap gap-1 px-3">
        <button
          v-for="c in highlightColors"
          :key="'h-' + c.name"
          type="button"
          class="w-6 h-6 rounded-full border border-neutral-600 hover:border-neutral-400 transition-colors flex items-center justify-center"
          :style="{ backgroundColor: c.value === null ? 'transparent' : c.value }"
          :title="c.name"
          :aria-label="c.value === null ? 'No background' : `${c.name} background`"
          :aria-pressed="isActiveHighlight(c.value)"
          @click="setHighlight(c.value)"
        >
          <Check v-if="isActiveHighlight(c.value)" :size="12" class="text-white drop-shadow-sm" />
          <span v-if="c.value === null" class="text-[10px] text-neutral-400">✕</span>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import type { Editor } from '@tiptap/vue-3';
import { ChevronDown, Check } from 'lucide-vue-next';
import { usePopupKeys } from '../../../composables/usePopupKeys.ts';

const props = defineProps<{ editor: Editor }>();

const open = ref(false);
const wrapperRef = ref<HTMLElement>();
usePopupKeys({
  isOpen: () => open.value,
  close: () => {
    open.value = false;
  },
});

/** The colours a document may name. What is stored is the token, so a text keeps its contrast in both themes */
const COLORS = [
  { name: 'Purple', tag: 3 },
  { name: 'Red', tag: 5 },
  { name: 'Yellow', tag: 7 },
  { name: 'Blue', tag: 1 },
  { name: 'Green', tag: 4 },
  { name: 'Orange', tag: 2 },
  { name: 'Pink', tag: 8 },
  { name: 'Gray', tag: 9 },
] as const;

const textColors = [{ name: 'Default', value: null }, ...COLORS.map(({ name, tag }) => ({ name, value: `rgb(var(--tag-${tag}))` }))];
const highlightColors = [
  { name: 'None', value: null },
  ...COLORS.map(({ name, tag }) => ({ name, value: `rgb(var(--tag-${tag}) / 0.25)` })),
];

const currentColor = computed(() => {
  return props.editor.getAttributes('textStyle').color || 'rgb(var(--fg))';
});

function isActiveColor(value: string | null) {
  if (value === null) return !props.editor.getAttributes('textStyle').color;
  return props.editor.getAttributes('textStyle').color === value;
}

function isActiveHighlight(value: string | null) {
  if (value === null) return !props.editor.isActive('highlight');
  return props.editor.isActive('highlight', { color: value });
}

function setTextColor(value: string | null) {
  if (value === null) {
    props.editor.chain().focus().unsetColor().run();
  } else {
    props.editor.chain().focus().setColor(value).run();
  }
  open.value = false;
}

function setHighlight(value: string | null) {
  if (value === null) {
    props.editor.chain().focus().unsetHighlight().run();
  } else {
    props.editor.chain().focus().setHighlight({ color: value }).run();
  }
  open.value = false;
}

function onClickOutside(event: MouseEvent) {
  if (open.value && wrapperRef.value && !wrapperRef.value.contains(event.target as Node)) {
    open.value = false;
  }
}

/** What it is about has changed, by typing over it say, and the bubble menu it is in may be gone */
const close = () => {
  open.value = false;
};

onMounted(() => {
  document.addEventListener('click', onClickOutside);
  props.editor.on('selectionUpdate', close);
});
onBeforeUnmount(() => {
  document.removeEventListener('click', onClickOutside);
  props.editor.off('selectionUpdate', close);
});
</script>
