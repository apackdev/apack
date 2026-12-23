<template>
  <BubbleMenu
    :editor="editor"
    :options="{ inline: true }"
    :should-show="shouldShow"
    role="toolbar"
    aria-label="Text format"
    :class="FLOATING_BAR"
    @keydown.esc.prevent="leave"
  >
    <div class="flex items-center gap-px p-px">
      <template v-if="schema.nodes.heading">
        <BubbleMenuNodeSelector :editor="editor" />
        <span class="h-4 w-px bg-line" />
      </template>
      <IconButton
        v-for="{ name, ...button } in marks"
        :key="name"
        v-bind="button"
        :pressed="editor.isActive(name)"
        @click="editor.chain().focus().toggleMark(name).run()"
      />
      <IconButton :icon="Link" :label="isLink ? 'Edit link' : 'Add link'" :tone="isLink ? 'accent' : 'neutral'" @click="link?.show()" />
      <template v-if="schema.marks.highlight">
        <span class="h-4 w-px bg-line" />
        <BubbleMenuColorSelector :editor="editor" />
      </template>
    </div>
    <BubbleMenuLinkInput ref="link" :editor="editor" />
  </BubbleMenu>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, useTemplateRef } from 'vue';
import { BubbleMenu } from '@tiptap/vue-3/menus';
import type { Editor } from '@tiptap/vue-3';
import type { Editor as CoreEditor } from '@tiptap/core';
import type { EditorState } from '@tiptap/pm/state';
import { Bold, Code, Italic, Link, Strikethrough, Underline } from 'lucide-vue-next';
import IconButton from '../../design/IconButton.vue';
import BubbleMenuColorSelector from './bubble-menu/BubbleMenuColorSelector.vue';
import BubbleMenuLinkInput from './bubble-menu/BubbleMenuLinkInput.vue';
import BubbleMenuNodeSelector from './bubble-menu/BubbleMenuNodeSelector.vue';
import { FLOATING_BAR } from './internal/floating-bar.ts';

/** What can be made of the text that is selected, over it */
const props = defineProps<{ editor: Editor }>();

const MARKS = [
  { name: 'bold', label: 'Bold', icon: Bold, shortcut: 'cmd+b' },
  { name: 'italic', label: 'Italic', icon: Italic, shortcut: 'cmd+i' },
  { name: 'underline', label: 'Underline', icon: Underline, shortcut: 'cmd+u' },
  { name: 'strike', label: 'Strikethrough', icon: Strikethrough, shortcut: 'cmd+shift+s' },
  { name: 'code', label: 'Inline code', icon: Code, shortcut: 'cmd+e' },
] as const;

// What a text may have is another matter in a page and in a message
const { schema } = props.editor;
const marks = MARKS.filter(({ name }) => name in schema.marks);

const isLink = computed(() => props.editor.isActive('link'));
const link = useTemplateRef('link');

function leave() {
  link.value?.hide();
  props.editor.commands.focus();
}

let isRightClicked = false;
const onPress = (event: MouseEvent) => (isRightClicked = event.type === 'contextmenu');
const PRESSES = ['contextmenu', 'mousedown'] as const;
onMounted(() => PRESSES.forEach((name) => props.editor.view.dom.addEventListener(name, onPress)));
onBeforeUnmount(() => {
  if (!props.editor.isDestroyed) PRESSES.forEach((name) => props.editor.view.dom.removeEventListener(name, onPress));
});

const NOT_TEXT = ['image', 'subDocumentLink', 'reference'];

/** Not for what a right click selects, which has a menu of its own */
function shouldShow({ editor, state }: { editor: CoreEditor; state: EditorState }) {
  return !isRightClicked && !state.selection.empty && !editor.isEmpty && !NOT_TEXT.some((node) => editor.isActive(node));
}
</script>
