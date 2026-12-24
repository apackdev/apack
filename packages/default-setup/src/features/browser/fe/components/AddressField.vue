<template>
  <!-- Two cells of the toolbar's grid: the field in its row, and what is suggested in one of its own under it. It is
       drawn over nothing: the page below lies over whatever of the window is there, so it gets less room instead. -->
  <div class="contents">
    <TextField
      ref="field"
      :model-value="content"
      label="Address"
      hide-label
      role="combobox"
      aria-autocomplete="both"
      :aria-expanded="listed.length > 0"
      :aria-controls="listId"
      :aria-activedescendant="place === -1 ? undefined : `${listId}-${place}`"
      placeholder="Type an address or what to look for"
      autocomplete="off"
      spellcheck="false"
      @focus="text ??= address"
      @blur="stopTyping"
      @input="type($event as InputEvent)"
      @keydown="onKey"
      @mousedown="press"
      @click="select"
      @auxclick.middle.prevent="leaveFor('open')"
    />
    <div
      v-if="listed.length > 0"
      :id="listId"
      role="listbox"
      aria-label="Suggestions"
      class="col-span-full row-start-2 mt-1.5 max-h-72 overflow-y-auto border-t border-line pt-1"
      @mousedown.prevent
    >
      <!-- The field keeps the focus, and has the keys that go through these -->
      <div
        v-for="(page, index) in listed"
        :id="`${listId}-${index}`"
        :key="page.url"
        role="option"
        tabindex="-1"
        :aria-selected="index === place"
        class="flex h-8 cursor-default items-center gap-2 rounded px-2 text-sm"
        :class="index === place ? 'bg-selected' : 'hover:bg-hover'"
        @mousedown.left="leaveFor('go', page.url)"
      >
        <SiteIcon :src="page.icon" />
        <span v-if="page.title" class="truncate text-fg">{{ page.title }}</span>
        <span class="truncate" :class="page.title ? 'text-xs text-fg-muted' : 'text-fg'">{{ shownAddress(page.url) }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, useId, useTemplateRef, watch } from 'vue';
import TextField from '@apackdev/ui/design/TextField';
import { addressOf, completionOf, shownAddress } from '../../address.ts';
import type { Suggestion } from '../tabs.ts';
import SiteIcon from './SiteIcon.vue';

const props = defineProps<{
  /** Where the page is, which the field says until something is typed */
  address: string;
  /** The pages that fit what is typed, the likeliest first */
  suggestions: readonly Suggestion[];
}>();

const emit = defineEmits<{
  /** What is typed so far, and '' once nothing is */
  type: [text: string];
  go: [url: string];
  /** The same in a tab of its own */
  open: [url: string];
  /** Backed out of with Escape */
  leave: [];
}>();

const field = useTemplateRef('field');
const input = () => (field.value?.$el as HTMLElement | undefined)?.querySelector('input');
const hasFocus = () => document.activeElement === input();
const listId = useId();

/** What was typed, and nothing while the field only says where the page is */
const text = ref<string>();
/** Something was written last, and not taken away */
const isForward = ref(false);
const isListed = ref(false);
/** The suggestion the arrow keys are at */
const chosen = shallowRef<Suggestion>();

const listed = computed(() => (isListed.value ? props.suggestions : []));
const place = computed(() => listed.value.findIndex((page) => page.url === chosen.value?.url));

/** What of the likeliest address comes after what was typed. It is marked in the field, so what is typed next replaces it. */
const rest = computed(() => {
  const [likeliest] = listed.value;
  return isForward.value && !chosen.value && likeliest ? completionOf(text.value ?? '', likeliest.url) : '';
});
const content = computed(() => chosen.value?.url ?? (text.value === undefined ? props.address : text.value + rest.value));

function write() {
  const element = input();
  if (!element) return;
  if (element.value !== content.value) element.value = content.value;
  if (rest.value) element.setSelectionRange(content.value.length - rest.value.length, content.value.length);
}
onMounted(write);
// What was typed is watched too: the same content can be the field's again after a letter was typed into it
watch([content, text], write, { flush: 'post' });

function type({ inputType, isComposing }: InputEvent) {
  text.value = input()?.value ?? '';
  // What was taken away isn't put back, and nothing is written into a word that is still being composed
  isForward.value = inputType.startsWith('insert') && !isComposing;
  isListed.value = true;
  chosen.value = undefined;
  emit('type', text.value);
}

/** The press that is under way brings the keyboard here */
let isEntering = false;
function press() {
  isEntering = !hasFocus();
}

/** Takes the whole address with the click that comes into the field, unless it went over a part of it, which is taken then */
function select() {
  const element = input();
  if (isEntering && element && element.selectionStart === element.selectionEnd) element.select();
}

/** Forgets what was typed, once the field is left. It isn't when the person turns to another window. */
function stopTyping() {
  if (hasFocus()) return;
  text.value = undefined;
  dismiss();
  emit('type', '');
}

function dismiss() {
  isListed.value = false;
  chosen.value = undefined;
}

/** Where Enter goes: to the suggestion the arrows are at, to the page the field is completed to, or to what was typed */
function target(): string {
  if (chosen.value) return chosen.value.url;
  if (rest.value) return listed.value[0].url;
  const typed = content.value.trim();
  return typed && addressOf(typed);
}

function leaveFor(how: 'go' | 'open', url = target()) {
  if (!url) return;
  input()?.blur();
  if (how === 'go') emit('go', url);
  else emit('open', url);
}

function onKey(event: KeyboardEvent) {
  if (event.isComposing || !act(event)) return;
  event.preventDefault();
  event.stopPropagation();
}

/** Does what a key asks for, and answers whether the field itself is to do nothing for it */
function act({ key, metaKey, ctrlKey, repeat }: KeyboardEvent): boolean {
  if (key === 'Enter') {
    // Once, however long it is held
    if (!repeat) leaveFor(metaKey || ctrlKey ? 'open' : 'go');
    return true;
  }
  if (key === 'Escape') {
    if (listed.value.length > 0) dismiss();
    else {
      input()?.blur();
      emit('leave');
    }
    return true;
  }
  if ((key === 'ArrowDown' || key === 'ArrowUp') && listed.value.length > 0) {
    // Up from the first is what was typed
    chosen.value = listed.value[Math.min(place.value + (key === 'ArrowDown' ? 1 : -1), listed.value.length - 1)];
    return true;
  }
  // Going on in the field, or on from it, takes the rest as if it had been typed
  if (rest.value && ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Tab'].includes(key)) {
    text.value = content.value;
    isForward.value = false;
    emit('type', text.value);
    return key === 'Tab';
  }
  return false;
}

defineExpose({
  focus() {
    field.value?.focus();
    field.value?.select();
  },
});
</script>
