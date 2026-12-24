<template>
  <TrackedContextMenuRoot>
    <ContextMenuTrigger as-child>
      <div class="relative w-full h-full" @pointerdown.capture="seen">
        <!-- `as-child` clones the element it is given, and a ref on that one is bound for the first instance alone: this is a child of it -->
        <div ref="container" class="w-full h-full bg-surface py-1 px-2"></div>
        <TerminalRewind :terminal-info="terminalInfo" />
      </div>
    </ContextMenuTrigger>
    <ContextMenuPortal>
      <ContextMenuContent :class="MENU_CONTENT_CLASS" :side-offset="5">
        <ContextMenuItem v-if="hasSelection" @select="copySelection" :class="MENU_ITEM_CLASS">
          <Copy class="w-4 h-4" />
          Copy
        </ContextMenuItem>
        <ContextMenuItem @select="pasteClipboard" :class="MENU_ITEM_CLASS">
          <ClipboardPaste class="w-4 h-4" />
          Paste
        </ContextMenuItem>
        <ContextMenuItem @select="selectAll" :class="MENU_ITEM_CLASS">
          <TextSelect class="w-4 h-4" />
          Select All
        </ContextMenuItem>
        <ContextMenuSeparator :class="MENU_SEPARATOR_CLASS" />
        <ContextMenuItem @select="clearTerminal" :class="MENU_ITEM_CLASS">
          <Eraser class="w-4 h-4" />
          Clear
        </ContextMenuItem>
        <TerminalMenuExtras :terminal-id="terminalInfo.id" :attachment="() => attachment" />
        <ContextMenuSeparator :class="MENU_SEPARATOR_CLASS" />
        <ContextMenuItem @select="send({ type: 'terminal.RESTART', terminalId: terminalInfo.id })" :class="MENU_ITEM_CLASS">
          <RotateCcw class="w-4 h-4" />
          Restart Terminal
        </ContextMenuItem>
        <ContextMenuItem @select="send({ type: 'terminal.CLOSE', terminalId: terminalInfo.id })" :class="MENU_ITEM_DANGER_CLASS">
          <Trash2 class="w-4 h-4" />
          Kill Terminal
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenuPortal>
  </TrackedContextMenuRoot>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
import { ClipboardPaste, Copy, Eraser, RotateCcw, TextSelect, Trash2 } from 'lucide-vue-next';
import { ContextMenuContent, ContextMenuItem, ContextMenuPortal, ContextMenuSeparator, ContextMenuTrigger } from 'reka-ui';
import TrackedContextMenuRoot from '@apackdev/ui/design/TrackedContextMenuRoot';
import { useState } from '#generated/fe.ts';
import { terminalPool, type TerminalAttachment } from '../../utils/terminal-pool.ts';
import { MENU_CONTENT_CLASS, MENU_ITEM_CLASS, MENU_ITEM_DANGER_CLASS, MENU_SEPARATOR_CLASS } from '../explorer/constants.ts';
import type { TerminalInfo } from './state.ts';
import TerminalMenuExtras from './TerminalMenuExtras.vue';
import TerminalRewind from './TerminalRewind.vue';
import { useStatusSeen } from './useStatusSeen.ts';

/** One terminal, drawn beside the list for as long as this is mounted: another one is another of these, so give it a `key` */
const { terminalInfo } = defineProps<{ terminalInfo: TerminalInfo }>();

const { send: sendCode, child } = useState('code');
const { send } = useState(() => child('terminal'));
useStatusSeen(() => terminalInfo.id);

const container = useTemplateRef('container');
const hasSelection = ref(false);
let attachment: TerminalAttachment | null = null;

/** The person is looking at it, so what was waiting for them to has been seen */
const seen = () => send({ type: 'terminal.SEEN', terminalId: terminalInfo.id });

const copySelection = () => void attachment?.copy();
const selectAll = () => attachment?.selectAll();
const clearTerminal = () => attachment?.clear();

const pasteClipboard = () => {
  // As a paste and not as input: the program is told that it is one, and what could run a command is shown first
  void navigator.clipboard
    .readText()
    .then((text) => {
      if (text) attachment?.paste(text);
    })
    .catch(() => {});
};

// It has the keys only where they were asked for (`terminalPool.focus`): it is mounted for much that nobody asked for
onMounted(() => {
  terminalPool.ensure(terminalInfo);
  attachment = terminalPool.attach(terminalInfo.id, container.value!, {
    onSelectionChange: (has) => {
      hasSelection.value = has;
    },
    // A path a program printed opens as the file it names, where the explorer opens every other
    onOpenPath: (path, at) => sendCode({ type: 'OPEN_FILE', path, at }),
  });
  seen();
});
onBeforeUnmount(() => attachment?.release());

defineExpose({
  /** Fits it to its place at once, for an edge that is being dragged */
  refit: () => attachment?.refit(),
});
</script>
