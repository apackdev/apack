<template>
  <div
    class="absolute left-0 z-panel flex transition-opacity duration-fast has-[:focus-visible]:opacity-100"
    :class="!buttonVisible && 'opacity-0'"
    :style="{ top: `${buttonTop}px` }"
    role="presentation"
    @focusin="pointAtSelection"
    @mouseenter="buttonVisible = true"
    @mouseleave="buttonVisible = isOpen"
  >
    <Menu :open="isOpen" :items="items" @update:open="$event ? openHere() : (isOpen = false)">
      <IconButton :icon="Plus" label="Add block" size="sm" />
    </Menu>
    <IconButton
      :icon="GripVertical"
      label="Move block (up and down arrow keys)"
      size="sm"
      class="!w-4 cursor-grab active:cursor-grabbing"
      draggable="true"
      @keydown.up.prevent="moveBlock(-1)"
      @keydown.down.prevent="moveBlock(1)"
      @mousedown.stop="onDragHandleMouseDown"
      @mouseup="onDragHandleMouseUp"
      @dragstart="onDragStart"
      @dragend="onDragEnd"
    />
  </div>

  <!-- Where the block that is dragged goes -->
  <div
    v-if="dropIndicatorTop !== null"
    class="pointer-events-none absolute left-[3.25rem] right-0 z-panel h-0.5 rounded-full bg-accent"
    :style="{ top: `${dropIndicatorTop}px` }"
  />
</template>

<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { Editor } from '@tiptap/vue-3';
import { EXTRA_BLOCK_ITEMS_KEY, type BlockItem } from '@apackdev/sdk/fe';
import { ChevronDown, GripVertical, Hash, Minus, Plus } from 'lucide-vue-next';
import IconButton from '../../design/IconButton.vue';
import Menu from '../../design/Menu.vue';
import { useBlockHandle } from './composables/useBlockHandle.ts';
import { BLOCK_KINDS } from './internal/block-kinds.ts';
import { onEditor } from './internal/on-editor.ts';

/** The two buttons beside the block that is pointed at: one adds a block there, the other moves it */
const props = defineProps<{ editor: Editor }>();

const {
  buttonVisible,
  buttonTop,
  hoveredBlockEl,
  dropIndicatorTop,
  resolveBlock,
  updateButtonPosition,
  onDragHandleMouseDown,
  onDragHandleMouseUp,
  onDragStart,
  onDragEnd,
  pointAtSelection,
  moveBlock,
  mount,
} = useBlockHandle(() => props.editor);

const isOpen = ref(false);
watch(isOpen, (open) => {
  if (!open) buttonVisible.value = false;
});

/** Opens for an empty line: the one it stands at, or a new one after what is there. The text has the focus again after it */
async function openHere() {
  if (!hoveredBlockEl.value) return;
  const { editor } = props;
  const { view } = editor;
  view.focus();
  const pos = view.posAtDOM(hoveredBlockEl.value, 0);
  const $pos = view.state.doc.resolve(pos);
  const { nodeAfter } = $pos;

  if (!nodeAfter?.isAtom && !$pos.parent.textContent.trim()) {
    editor.commands.setTextSelection(pos);
  } else {
    editor.commands.insertContentAt(nodeAfter?.isAtom ? pos + nodeAfter.nodeSize : $pos.end() + 1, { type: 'paragraph' });
    // Which closes it, the text having changed
    await nextTick();
    const line = resolveBlock(view.domAtPos(view.state.selection.from).node, view.dom);
    if (line) {
      hoveredBlockEl.value = line;
      updateButtonPosition(line);
    }
  }
  isOpen.value = true;
}

const BLOCKS: readonly BlockItem[] = [
  {
    label: 'Reference',
    icon: Hash,
    command: ({ view }) => view.dispatch(view.state.tr.insertText('#')),
  },
  ...BLOCK_KINDS,
  { label: 'Horizontal line', icon: Minus, command: (editor) => editor.chain().focus().setHorizontalRule().run() },
  { label: 'Details', icon: ChevronDown, command: (editor) => editor.chain().focus().setDetails().run() },
];

const more = inject(EXTRA_BLOCK_ITEMS_KEY, []);
const items = computed(() => [...more, ...BLOCKS].map(({ label, icon, command }) => ({ label, icon, run: () => add(command) })));

function add(command: BlockItem['command']) {
  const { editor } = props;
  if (hoveredBlockEl.value) editor.commands.setTextSelection(editor.view.posAtDOM(hoveredBlockEl.value, 0));
  command(editor);
}

onEditor(props.editor, 'transaction', ({ transaction }) => {
  if (!transaction.docChanged) return;
  isOpen.value = false;
  buttonVisible.value = false;
});

let unmountHandle: (() => void) | undefined;
onMounted(() => (unmountHandle = mount(() => isOpen.value)));
onBeforeUnmount(() => unmountHandle?.());
</script>
