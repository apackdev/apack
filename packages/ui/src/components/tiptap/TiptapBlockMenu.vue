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
    <Menu v-model:open="isOpen" :items="items">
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
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { Editor } from '@tiptap/vue-3';
import { EXTRA_BLOCK_ITEMS_KEY, type BlockItem } from '@apackdev/sdk/fe';
import { ChevronDown, GripVertical, Hash, Minus, Plus } from 'lucide-vue-next';
import IconButton from '../../design/IconButton.vue';
import Menu from '../../design/Menu.vue';
import { useBlockHandle } from './composables/internal/useBlockHandle.ts';
import { BLOCK_KINDS } from './internal/block-kinds.ts';
import { onEditor } from './internal/on-editor.ts';

/** The two buttons beside the block that is pointed at: one adds a block there, the other moves it */
const props = defineProps<{ editor: Editor }>();

const {
  buttonVisible,
  buttonTop,
  hoveredBlockEl,
  dropIndicatorTop,
  onDragHandleMouseDown,
  onDragHandleMouseUp,
  onDragStart,
  onDragEnd,
  pointAtSelection,
  moveBlock,
  mount,
} = useBlockHandle(() => props.editor);

const isOpen = ref(false);
/** The block it was opened for. Once something is chosen, the pointer may be over another one, and the cursor in a third */
let openedFor: HTMLElement | null = null;
watch(isOpen, (open) => {
  if (open) openedFor = hoveredBlockEl.value;
  else buttonVisible.value = false;
});

const BLOCKS: readonly BlockItem[] = [
  {
    label: 'Reference',
    icon: Hash,
    command: ({ view }) => view.dispatch(view.state.tr.insertText('#')),
  },
  ...BLOCK_KINDS,
  { label: 'Horizontal line', icon: Minus, command: (editor) => editor.chain().focus().setHorizontalRule().run() },
  { label: 'Collapsible section', icon: ChevronDown, command: (editor) => editor.chain().focus().setDetails().run() },
];

const more = inject(EXTRA_BLOCK_ITEMS_KEY, []);
const items = computed(() => [...more, ...BLOCKS].map(({ label, icon, command }) => ({ label, icon, run: () => add(command) })));

/** On the line it stands at if that is empty, and on a new one after it if not */
function add(command: BlockItem['command']) {
  const { editor } = props;
  if (!openedFor) return;
  editor.view.focus();
  const pos = editor.view.posAtDOM(openedFor, 0);
  const $pos = editor.state.doc.resolve(pos);
  // A picture or a rule, which holds nothing
  const whole = $pos.nodeAfter?.isAtom ? $pos.nodeAfter : undefined;
  if (!whole && !$pos.parent.textContent.trim()) editor.commands.setTextSelection(pos);
  else editor.commands.insertContentAt(whole ? pos + whole.nodeSize : $pos.end() + 1, { type: 'paragraph' });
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
