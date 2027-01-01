<template>
  <Teleport to="body">
    <div
      ref="panel"
      class="fixed z-popover flex max-h-72 min-w-56 flex-col overflow-hidden rounded-lg border border-line-strong bg-overlay text-sm text-fg shadow-popover"
      :class="items.some(({ description }) => description) ? 'max-w-lg' : 'max-w-80'"
      :style="{ left: `${place.left}px`, top: `${place.top}px` }"
    >
      <!-- From the keyboard, Backspace in the text goes back -->
      <div
        v-if="heading"
        role="presentation"
        class="flex shrink-0 cursor-default items-center gap-2 border-b border-line px-3 py-1.5 text-xs text-fg-muted hover:text-fg"
        @mousedown.prevent="emit('back')"
      >
        <ArrowLeft :size="12" aria-hidden="true" />{{ heading }}
      </div>
      <div v-if="items.length > 0" :id="listId" role="listbox" :aria-label="label" class="min-h-0 overflow-y-auto p-1">
        <div
          v-for="(item, index) in items"
          :id="`${listId}-${index}`"
          :key="item.id"
          role="option"
          tabindex="-1"
          :aria-selected="index === marked"
          class="flex cursor-default select-none items-center gap-2 rounded px-2 py-1"
          :class="index === marked && 'bg-selected'"
          @mousedown.prevent="emit('choose', item)"
          @mousemove="marked = index"
        >
          <component :is="item.icon" v-if="item.icon" :size="14" class="shrink-0 text-fg-muted" aria-hidden="true" />
          <span class="truncate" :class="item.description ? 'max-w-40 shrink-0' : 'min-w-0 flex-1'">{{ item.label }}</span>
          <span v-if="item.description" class="min-w-0 flex-1 truncate text-xs text-fg-muted">{{ item.description }}</span>
          <span v-if="item.detail" class="max-w-24 shrink-0 truncate text-xs text-fg-muted">{{ item.detail }}</span>
        </div>
      </div>
      <p v-else-if="!note" role="status" class="px-3 py-2 text-fg-subtle">{{ none }}</p>
      <p v-if="note" role="status" class="shrink-0 px-3 py-2 text-xs text-fg-subtle" :class="items.length > 0 && 'border-t border-line'">
        {{ note }}
      </p>
    </div>
  </Teleport>
</template>

<script lang="ts">
/** Something that can be written at a place in a text */
export interface Suggestion {
  id: string;
  label: string;
  icon?: Component;
  /** What else tells it from the others: its code */
  detail?: string;
  /** What it is, in a line beside its label */
  description?: string;
}
</script>

<script setup lang="ts" generic="Item extends Suggestion">
import { nextTick, onBeforeUnmount, onMounted, ref, useId, useTemplateRef, watch, type Component } from 'vue';
import type { Editor } from '@tiptap/core';
import { ArrowLeft } from 'lucide-vue-next';
import { placeBeside } from '../../design/internal/place-beside.ts';

/** What can be written where the cursor is, beside it. The text keeps the focus, so its keys are taken from it meanwhile */
const props = defineProps<{
  editor: Editor;
  /** The place in the text it stands at: that of the letter that opened it */
  at: number;
  /** What it lists, for a screen reader: `Commands` */
  label: string;
  items: readonly Item[];
  /** What it says while there is nothing to list */
  none: string;
  /** What it says below what it lists, and in the place of `none`: that more is looked for, or what is missing and why */
  note?: string;
  /** For a list that another led to: what this one has, which leads back to it */
  heading?: string;
  /** The one that is marked at first, by its id: the first of them, where it isn't given */
  start?: string;
}>();

const emit = defineEmits<{
  choose: [item: Item];
  back: [];
  /** With Escape, or by a press somewhere else, as on the button that sends the text. What was typed is left as it is */
  close: [by: 'escape' | 'press'];
}>();

const listId = useId();
const panel = useTemplateRef('panel');
const startIn = (items: readonly Item[], start?: string) =>
  Math.max(
    items.findIndex(({ id }) => id === start),
    0,
  );
const marked = ref(startIn(props.items, props.start));
/**
 * What was written as the mark was last put at the start. Until something else is, what comes or goes leaves the mark on what it
 * is on. A start that comes itself takes it, unless the user has put it on another
 */
let written = props.editor.state.doc;
watch([() => props.items, () => props.start], ([items, start], [before, startBefore]) => {
  const { doc } = props.editor.state;
  const isAnew = doc !== written || (start !== startBefore && marked.value === startIn(before, startBefore));
  const stays = isAnew ? -1 : items.findIndex(({ id }) => id === before[marked.value]?.id);
  written = doc;
  void mark(stays < 0 ? startIn(items, start) : stays);
});

const place = ref({ left: 0, top: 0 });
function putInPlace() {
  if (!panel.value || props.editor.isDestroyed) return;
  const { left, top, bottom } = props.editor.view.coordsAtPos(Math.min(props.at, props.editor.state.doc.content.size));
  const view = { width: window.innerWidth, height: window.innerHeight };
  place.value = placeBeside(new DOMRect(left, top, 0, bottom - top), panel.value.getBoundingClientRect(), 'top', view, 'start');
}

// Before it is painted, so it is never seen anywhere else
watch(() => [props.at, props.items, props.heading, props.note], putInPlace, { flush: 'post' });

// The text has the focus, so it is what tells a screen reader which one is marked
const { dom } = props.editor.view;
watch(
  [() => props.items, marked],
  () => {
    if (props.items.length > 0) {
      dom.setAttribute('aria-controls', listId);
      dom.setAttribute('aria-activedescendant', `${listId}-${marked.value}`);
    } else forget();
  },
  { immediate: true, flush: 'post' },
);
function forget() {
  dom.removeAttribute('aria-controls');
  dom.removeAttribute('aria-activedescendant');
}

async function mark(index: number) {
  marked.value = Math.max(0, Math.min(index, props.items.length - 1));
  await nextTick();
  panel.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
}

/** Whether the arrow to the right has nothing to do in the text */
const isAtEnd = () => props.editor.state.selection.$head.parentOffset === props.editor.state.selection.$head.parent.content.size;

const KEYS: Record<string, () => void> = {
  ArrowDown: () => void mark(marked.value + 1),
  ArrowUp: () => void mark(marked.value - 1),
  Enter: choose,
  Tab: choose,
  Escape: () => emit('close', 'escape'),
};

function choose() {
  const item = props.items[marked.value];
  if (item) emit('choose', item);
}

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing) return;
  const act = KEYS[event.key] ?? (event.key === 'ArrowRight' && isAtEnd() ? choose : undefined);
  if (!act) return;
  event.preventDefault();
  event.stopPropagation();
  act();
}

function onPress({ target }: MouseEvent) {
  if (!panel.value?.contains(target as Node)) emit('close', 'press');
}

onMounted(() => {
  putInPlace();
  if (marked.value > 0) void mark(marked.value);
  dom.addEventListener('keydown', onKeydown, true);
  document.addEventListener('mousedown', onPress, true);
  window.addEventListener('scroll', putInPlace, true);
  window.addEventListener('resize', putInPlace);
});
onBeforeUnmount(() => {
  forget();
  dom.removeEventListener('keydown', onKeydown, true);
  document.removeEventListener('mousedown', onPress, true);
  window.removeEventListener('scroll', putInPlace, true);
  window.removeEventListener('resize', putInPlace);
});
</script>
