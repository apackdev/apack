<template>
  <BubbleMenu
    :editor="editor"
    :should-show="({ editor: { state } }) => pictureIn(state) !== undefined"
    role="toolbar"
    aria-label="Image"
    :class="FLOATING_BAR"
    @keydown.esc.prevent="editor.commands.focus()"
  >
    <div class="flex gap-px p-px">
      <IconButton :icon="Eye" label="View image" @click="emit('viewImage', src)" />
      <CopyButton :picture="src" label="Copy image" size="md" />
      <IconButton :icon="Scaling" label="Resize image" :aria-expanded="isResizing" @click="isResizing = !isResizing" />
      <IconButton :icon="Trash2" label="Delete image" tone="danger" @click="editor.chain().focus().deleteSelection().run()" />
    </div>
    <div v-if="isResizing" class="border-t border-line px-2 py-1">
      <Slider
        label="Image width"
        hide-label
        unit="%"
        :min="25"
        :max="100"
        :step="5"
        :model-value="width"
        @update:model-value="preview"
        @change="commit"
      />
    </div>
  </BubbleMenu>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { BubbleMenu } from '@tiptap/vue-3/menus';
import type { Editor } from '@tiptap/vue-3';
import { NodeSelection, type EditorState } from '@tiptap/pm/state';
import { Eye, Scaling, Trash2 } from 'lucide-vue-next';
import CopyButton from '../../design/CopyButton.vue';
import IconButton from '../../design/IconButton.vue';
import Slider from '../../design/Slider.vue';
import { getWidthFromSrc, setSrcWidth } from './extensions/resizable-image.ts';
import { FLOATING_BAR } from './internal/floating-bar.ts';
import { onEditor } from './internal/on-editor.ts';

/** What can be done with the picture that is selected, over it */
const props = defineProps<{ editor: Editor }>();

const emit = defineEmits<{ viewImage: [src: string] }>();

/** The address of the picture that is selected, if one is */
function pictureIn({ selection }: EditorState): string | undefined {
  return selection instanceof NodeSelection && selection.node.type.name === 'image' ? selection.node.attrs.src : undefined;
}

const src = computed(() => pictureIn(props.editor.state) ?? '');

const isResizing = ref(false);
onEditor(props.editor, 'selectionUpdate', () => (isResizing.value = false));

/** In percent of the text's own */
const width = ref(100);
watch(src, () => (width.value = getWidthFromSrc(src.value) ?? 100), { immediate: true });

function preview(percent: number) {
  width.value = percent;
  const picture = props.editor.view.nodeDOM(props.editor.state.selection.from);
  if (picture instanceof HTMLImageElement) picture.style.width = `${percent}%`;
}

/** It is written once the slider is let go */
function commit() {
  props.editor
    .chain()
    .focus()
    .updateAttributes('image', { src: setSrcWidth(src.value, width.value) })
    .run();
}
</script>
