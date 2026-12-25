<template>
  <div class="relative h-full w-full">
    <ContextMenu :items="menuItems" :label="`Actions for ${nameOfTerminal(terminalInfo)}`">
      <!-- Under a recording it goes on, and nobody types in what they don't see -->
      <div
        role="presentation"
        class="flex h-full w-full flex-col"
        :class="isFlashing ? 'bg-line-strong' : 'bg-surface'"
        :data-bell-flash="isFlashing || undefined"
        :inert="recording ? true : undefined"
        @pointerdown.capture="seen"
        @dragenter="keepFileDrag"
        @dragleave="keepFileDrag"
        @dragover="takeFileDrag"
        @drop="dropFiles"
      >
        <TerminalNotice
          :terminal-info="terminalInfo"
          :shown="shown"
          @restart="send({ type: 'terminal.RESTART', terminalId: terminalInfo.id })"
          @reconnect="attachment?.reconnect()"
          @dismiss="dismiss"
        />
        <div class="relative min-h-0 flex-1 px-2 py-1">
          <!-- The terminal is as large as this with its padding, so it has none. A ref on the outermost element of a menu would
               be bound for the first terminal alone, since the menu draws a copy of that one -->
          <div ref="container" class="h-full"></div>
          <div class="pointer-events-none absolute inset-x-2 top-2 z-panel flex flex-col items-end gap-1">
            <TerminalFindBar ref="findBar" class="pointer-events-auto" :shown="shown" :terminal="attachment" />
            <CommandBlocks
              v-if="listsCommands && shown.commands.length > 0"
              class="pointer-events-auto"
              :commands="shown.commands"
              :folded="shown.folded"
              @copy="attachment?.copyCommand($event)"
              @rerun="runAgain"
              @fold="(command, folded) => attachment?.setFolded(command, folded)"
            />
          </div>
          <ScrollToBottomFob :visible="!shown.following" @click="attachment?.followOutput()" />
        </div>
      </div>
    </ContextMenu>
    <TerminalRewind v-if="recording" :key="recording.session" :terminal-info="terminalInfo" :recording="recording" />
    <PasteQuestion ref="pasteQuestion" @closed="attachment?.focus()" />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue';
import { ClipboardCopy, ClipboardPaste, Copy, Eraser, History, Pin, PinOff, RotateCcw, Search, TextSelect } from 'lucide-vue-next';
import ContextMenu from '@apackdev/ui/design/ContextMenu';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import ScrollToBottomFob from '@apackdev/ui/design/ScrollToBottomFob';
import { useState } from '#generated/fe.ts';
import { nameOfTerminal } from '#features/terminal/terminal-name.ts';
import { dropShellOf, dropText } from '../../utils/drop-text.ts';
import { inGroups } from '../../utils/menu-groups.ts';
import { FIND_SHORTCUT, lastWithOutput, terminalPool, type TerminalAttachment } from '../../utils/terminal-pool.ts';
import CommandBlocks from './CommandBlocks.vue';
import PasteQuestion from './PasteQuestion.vue';
import type { TerminalInfo } from './state.ts';
import TerminalFindBar from './TerminalFindBar.vue';
import TerminalNotice from './TerminalNotice.vue';
import TerminalRewind from './TerminalRewind.vue';
import { useClosing } from './useClosing.ts';
import { useStatusSeen } from './useStatusSeen.ts';

/** A terminal, drawn in a tab or under the panels for as long as this is mounted: another one is another of these, so give it a `key` */
const { terminalInfo, listsCommands = false } = defineProps<{
  terminalInfo: TerminalInfo;
  /** Offers the commands that were run in it, where there is room for a list */
  listsCommands?: boolean;
}>();

const { send: sendCode, child } = useState('code');
const { state: terminals, send, child: childOf } = useState(() => child('terminal'));
useStatusSeen(() => terminalInfo.id);
const { closing } = useClosing();

/** The person is looking at it, so what was waiting for them to has been seen */
const seen = () => send({ type: 'terminal.SEEN', terminalId: terminalInfo.id });
/** Its bell rang a moment ago: the state says for how long that is shown */
const { state: signals } = useState(() => childOf('signals', terminalInfo.id));
const isFlashing = computed(() => signals.value?.armed.flash === true);

// The view is the pool's and outlives this. It has the keys only where somebody asked for them (`terminalPool.focus`), as a
// terminal is mounted for much that nobody asked for: another tab was gone to, a panel was drawn again
const shown = terminalPool.ensure(terminalInfo);
const container = useTemplateRef('container');
const findBar = useTemplateRef('findBar');
const pasteQuestion = useTemplateRef('pasteQuestion');
const attachment = shallowRef<TerminalAttachment | null>(null);
onMounted(() => {
  attachment.value = terminalPool.attach(terminalInfo.id, container.value!, {
    // A path a program printed opens as the file it names, where the explorer opens every other
    onOpenPath: (path, at) => sendCode({ type: 'OPEN_FILE', path, at }),
    onFind: () => void findBar.value?.open(),
    onPaste: (text) => pasteQuestion.value!.ask(text),
  });
  seen();
});
onBeforeUnmount(() => attachment.value?.release());

/** The recording of it that this window looks back through, while it does */
const recording = computed(() => {
  const open = terminals.value?.data.rewind;
  return open?.terminalId === terminalInfo.id ? open : null;
});
// Whoever comes back from it goes on in the terminal, which can have the keys once nothing covers it
watch(
  recording,
  (open, before) => {
    if (before && !open) attachment.value?.focus();
  },
  { flush: 'post' },
);

defineExpose({
  /** Fits it to its place at once, for an edge that is being dragged */
  refit: () => attachment.value?.refit(),
});

function menuItems(): MenuItem[] {
  const { id, active, recorded, target, kept } = terminalInfo;
  const terminal = attachment.value;
  return inGroups(
    [
      ...(shown.hasSelection ? [{ label: 'Copy', icon: Copy, run: () => void terminal?.copy() }] : []),
      { label: 'Paste', icon: ClipboardPaste, run: () => void terminal?.pasteClipboard() },
      { label: 'Select all', icon: TextSelect, run: () => terminal?.selectAll() },
    ],
    [
      { label: 'Clear', icon: Eraser, run: () => terminal?.clear() },
      { label: 'Find…', icon: Search, shortcut: FIND_SHORTCUT, run: () => void findBar.value?.open() },
      {
        label: 'Copy last command output',
        icon: ClipboardCopy,
        disabled: !lastWithOutput(shown.commands),
        run: () => void terminal?.copyLastOutput(),
      },
    ],
    [
      ...(active && (recorded || target)
        ? [
            {
              label: kept ? 'Stop when apack quits' : 'Keep running after apack quits',
              icon: kept ? PinOff : Pin,
              run: () => send({ type: 'terminal.KEEP', terminalId: id, kept: !kept }),
            },
          ]
        : []),
      ...(recorded ? [{ label: 'Rewind…', icon: History, run: () => send({ type: 'terminal.REWIND', terminalId: id }) }] : []),
    ],
    [{ label: 'Restart terminal', icon: RotateCcw, run: () => send({ type: 'terminal.RESTART', terminalId: id }) }, closing(id)],
  );
}

/** What it prints comes at the end, wherever the person had gone back to */
function runAgain(command: string) {
  send({ type: 'terminal.RUN', terminalId: terminalInfo.id, command });
  attachment.value?.followOutput();
}

/** What happened to it has been read, by somebody who goes on in it */
function dismiss() {
  attachment.value?.dismissNews();
  attachment.value?.focus();
}

const carriesFiles = ({ dataTransfer }: DragEvent) => dataTransfer?.types.includes('Files') ?? false;

/** Files over a terminal are its own to take: what is around it, which opens those let go there, is not told of them */
function keepFileDrag(event: DragEvent) {
  if (carriesFiles(event)) event.stopPropagation();
}

function takeFileDrag(event: DragEvent) {
  if (!carriesFiles(event)) return;
  event.preventDefault();
  event.dataTransfer!.dropEffect = 'copy';
}

/** Types the paths of files that are let go here, quoted for the shell it runs. Text that is dragged is left to the browser */
function dropFiles(event: DragEvent) {
  if (!carriesFiles(event)) return;
  // Taken also where nothing is typed: a file let go on the page would else open in the window
  event.preventDefault();
  const shell = dropShellOf(terminalInfo.shell);
  const pathOf = window.electronAPI?.fileUtils?.getPathForFile;
  if (shell === undefined || !pathOf) return;
  const text = dropText([...event.dataTransfer!.files].map((file) => pathOf(file)).filter(Boolean), shell);
  if (text) attachment.value?.paste(text);
}
</script>
