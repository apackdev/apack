<template>
  <BubbleMenu
    ref="bar"
    :plugin-key="key"
    :editor="editor"
    :options="OPTIONS"
    :should-show="shouldShow"
    role="toolbar"
    :aria-label="label"
    class="z-popover rounded-lg border border-line-strong bg-overlay text-fg shadow-popover"
    @keydown.esc.prevent="emit('leave')"
  >
    <slot />
  </BubbleMenu>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue';
import type { Editor } from '@tiptap/vue-3';
import type { Editor as CoreEditor } from '@tiptap/core';
import { PluginKey, type EditorState } from '@tiptap/pm/state';
import { BubbleMenu } from '@tiptap/vue-3/menus';

/** The bar that stands over what is selected in a text */
const props = defineProps<{
  editor: Editor;
  /** What it is for, for a screen reader */
  label: string;
  shouldShow: (at: { editor: CoreEditor; state: EditorState }) => boolean;
}>();

const emit = defineEmits<{ /** With Escape */ leave: [] }>();

/** What it keeps from the edges of the window */
const padding = 8;
const OPTIONS = { inline: true, flip: { padding }, shift: { padding } };

const key = new PluginKey('floatingBar');
const bar = useTemplateRef<{ $el: HTMLElement }>('bar');

// Once it is taller it would hide what it stands over
const sizes = new ResizeObserver(() => {
  if (!props.editor.isDestroyed) props.editor.view.dispatch(props.editor.state.tr.setMeta(key, 'updatePosition'));
});
onMounted(() => sizes.observe(bar.value!.$el));
onBeforeUnmount(() => sizes.disconnect());
</script>
