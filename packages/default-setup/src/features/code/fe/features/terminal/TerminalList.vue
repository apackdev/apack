<template>
  <div class="border-l border-neutral-800">
    <ContextMenuRoot v-for="terminal in terminals" :key="terminal.id">
      <ContextMenuTrigger as-child>
        <!-- A click anywhere on the row shows the terminal, as pressing its name does -->
        <div
          role="presentation"
          @click="!isInTab(terminal.id) ? selectTerminal(terminal.id) : undefined"
          data-terminal-row
          class="group flex items-center gap-1.5 px-2 py-1.5 text-xs transition-colors"
          :class="[
            isInTab(terminal.id)
              ? 'text-neutral-600 cursor-default'
              : panelTerminalId === terminal.id
                ? 'bg-neutral-800 text-neutral-200 cursor-pointer'
                : 'text-neutral-400 hover:bg-neutral-800/50 cursor-pointer',
          ]"
          :title="getShellName(terminal.shell) + ' — ' + getTerminalDisplayName(terminal) + (isInTab(terminal.id) ? ' (in tab)' : '')"
        >
          <TerminalIcon class="w-3 h-3 flex-shrink-0" />
          <!-- Inline rename input -->
          <div v-if="renamingTerminalId === terminal.id" role="presentation" @click.stop class="flex-1 min-w-0">
            <input
              ref="renameInput"
              v-model="renameValue"
              type="text"
              aria-label="Terminal name"
              @blur="finishRename"
              @keydown.enter.prevent="endRenameByKey($event, finishRename)"
              @keydown.esc="endRenameByKey($event, cancelRename)"
              class="w-full px-1 text-xs bg-transparent border border-primary-500 rounded text-neutral-200 focus:outline-none"
            />
          </div>
          <span v-else-if="isInTab(terminal.id)" class="flex-1 min-w-0 truncate"
            >{{ getTerminalDisplayName(terminal) }}<span class="sr-only"> (in tab)</span></span
          >
          <button
            v-else
            type="button"
            class="flex-1 min-w-0 truncate text-left"
            :aria-current="panelTerminalId === terminal.id || undefined"
            @click.stop="selectTerminal(terminal.id)"
            >{{ getTerminalDisplayName(terminal) }}</button
          >
          <span
            v-if="terminal.target"
            class="flex-shrink-0 rounded bg-neutral-700/60 px-1 text-[10px] text-neutral-300"
            :title="`Runs on ${terminal.target.label}`"
            data-terminal-on
            >{{ terminal.target.label }}</span
          >
          <TerminalActivityBadge
            :activity="terminalState?.data.activity[terminal.id]"
            :kept="terminal.kept === true"
            :status="statusToShow(terminal.statuses)"
          />
          <!-- **A terminal whose shell died is kept so its last output can be read**, which only works
               if the list says so: drawn like a live one, it invites typing that goes nowhere and gives
               no reason for the screen having stopped. -->
          <span
            v-if="terminal.exited"
            class="flex-shrink-0 text-[10px] uppercase tracking-wide text-amber-500/80"
            :title="exitedTitle(terminal)"
            >{{ !terminal.exited.unreached ? 'exited' : terminal.target ? 'not connected' : 'not started' }}</span
          >
          <button
            v-if="renamingTerminalId !== terminal.id"
            type="button"
            @click.stop="handleCloseTerminal(terminal)"
            class="p-0.5 rounded transition-colors opacity-0 group-hover:opacity-100 flex-shrink-0"
            title="Close terminal"
          >
            <X class="w-2.5 h-2.5 text-neutral-500 hover:text-red-400" />
          </button>
        </div>
      </ContextMenuTrigger>

      <ContextMenuPortal>
        <ContextMenuContent class="min-w-[160px] bg-neutral-900 border border-neutral-700 rounded-md shadow-lg py-1 z-50">
          <ContextMenuItem
            v-if="!isInTab(terminal.id)"
            @select="openInTab(terminal.id)"
            class="flex items-center gap-2 px-3 py-2 text-sm transition-colors cursor-pointer text-neutral-200 hover:bg-neutral-800 focus:bg-neutral-800 focus:outline-none"
          >
            <PanelTop :size="16" />
            Open in Tab
          </ContextMenuItem>
          <ContextMenuItem
            v-if="isInTab(terminal.id)"
            @select="moveToPanel(terminal.id)"
            class="flex items-center gap-2 px-3 py-2 text-sm transition-colors cursor-pointer text-neutral-200 hover:bg-neutral-800 focus:bg-neutral-800 focus:outline-none"
          >
            <PanelBottom :size="16" />
            Move back here
          </ContextMenuItem>
          <ContextMenuItem
            @select="startRename(terminal)"
            class="flex items-center gap-2 px-3 py-2 text-sm transition-colors cursor-pointer text-neutral-200 hover:bg-neutral-800 focus:bg-neutral-800 focus:outline-none"
          >
            <Edit :size="16" />
            Rename
          </ContextMenuItem>
          <ContextMenuItem
            @select="handleCloseTerminal(terminal)"
            class="flex items-center gap-2 px-3 py-2 text-sm transition-colors cursor-pointer text-red-400 hover:bg-neutral-800 focus:bg-neutral-800 focus:outline-none"
          >
            <Trash2 :size="16" />
            Close Terminal
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenuPortal>
    </ContextMenuRoot>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { Edit, PanelBottom, PanelTop, Terminal as TerminalIcon, Trash2, X } from 'lucide-vue-next';
import { ContextMenuContent, ContextMenuItem, ContextMenuPortal, ContextMenuRoot, ContextMenuTrigger } from 'reka-ui';
import { terminalSpokenOf } from '#features/terminal/terminal-name.ts';
import { useSettings, useState } from '#generated/fe.ts';
import { useTerminalActions } from '../../composables/useTerminalActions.ts';
import { terminalPool } from '../../utils/terminal-pool.ts';
import type { TerminalInfo } from './state.ts';
import { statusToShow } from './status.ts';
import TerminalActivityBadge from './TerminalActivityBadge.vue';

/** Every terminal there is, with what its programs say of themselves; one that is pressed is drawn beside them */
const { state: code, send: sendCode, child } = useState('code');
const { state: terminalState, send } = useState(() => child('terminal'));
const panelTerminalId = computed(() => code.value.data.panelTerminal.id);
const terminals = computed(() => terminalState.value?.data.terminals ?? []);

const settings = useSettings('code').value;
const confirmTerminalClose = computed(() => settings.value?.confirmTerminalClose ?? true);
const closeTerminalOnTabClose = computed(() => settings.value?.closeTerminalOnTabClose ?? true);
const { getTerminalDisplayName } = useTerminalActions(send, confirmTerminalClose, closeTerminalOnTabClose);

const isInTab = (terminalId: string) => code.value.data.tabs.tabs.some((tab) => tab.id === terminalId);
const getShellName = (shell?: string) => shell?.split('/').pop() ?? 'terminal';

/** What a terminal whose shell has gone says when you hover it */
const exitedTitle = (terminal: TerminalInfo) =>
  terminal.exited?.unreached
    ? terminal.target
      ? `Not connected to ${terminal.target.label}. Restart the terminal to connect`
      : 'Its shell could not be started. Restart the terminal to try again'
    : terminal.exited?.code == null
      ? 'The shell ended without a status (a signal)'
      : `The shell ended with status ${terminal.exited.code}`;

/** The one asked for has the keys as well: at once where it is drawn, else once it is */
const selectTerminal = (terminalId: string) => {
  terminalPool.focus(terminalId);
  sendCode({ type: 'SELECT_PANEL_TERMINAL', terminalId });
};

const openInTab = (terminalId: string) => {
  sendCode({ type: 'OPEN_TERMINAL_IN_TAB', terminalId });
};

const moveToPanel = (terminalId: string) => {
  sendCode({ type: 'MOVE_TERMINAL_TO_PANEL', terminalId });
};

const handleCloseTerminal = (terminal: TerminalInfo) => {
  if (confirmTerminalClose.value) {
    const displayName = getTerminalDisplayName(terminal);
    if (!confirm(`Close terminal "${displayName}"?`)) return;
  }
  send({ type: 'terminal.CLOSE', terminalId: terminal.id });
};

// Rename
const renamingTerminalId = ref<string | null>(null);
const renameValue = ref('');
const renameInput = ref<HTMLInputElement[]>([]);

const startRename = (terminal: TerminalInfo) => {
  renamingTerminalId.value = terminal.id;
  renameValue.value = terminalSpokenOf(terminal);
};

// Focus the rename input when it appears + click-outside to dismiss
watch(renamingTerminalId, async (id) => {
  if (id) {
    // Wait for Vue to render the input, then focus
    await nextTick();
    // May need a second tick for the v-for array ref to populate
    await nextTick();
    const input = renameInput.value?.[0];
    input?.focus();
    input?.select();
    document.addEventListener('mousedown', onDocumentClick, true);
  } else {
    document.removeEventListener('mousedown', onDocumentClick, true);
  }
});

const onDocumentClick = (e: MouseEvent) => {
  if (!renamingTerminalId.value) return;
  const input = renameInput.value?.[0];
  if (input && !input.contains(e.target as Node)) {
    finishRename();
  }
};

const finishRename = () => {
  if (renamingTerminalId.value && renameValue.value.trim()) {
    send({
      type: 'terminal.RENAME',
      terminalId: renamingTerminalId.value,
      customTitle: renameValue.value.trim(),
    });
  }
  cancelRename();
};

const cancelRename = () => {
  renamingTerminalId.value = null;
  renameValue.value = '';
};

/** Ends the rename from the keyboard, which goes on from the terminal's row */
const endRenameByKey = async (event: KeyboardEvent, end: () => void) => {
  const row = (event.target as HTMLElement).closest('[data-terminal-row]');
  end();
  await nextTick();
  row?.querySelector('button')?.focus();
};

onBeforeUnmount(() => document.removeEventListener('mousedown', onDocumentClick, true));
</script>
