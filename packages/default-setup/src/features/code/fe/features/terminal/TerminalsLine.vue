<template>
  <!-- A click anywhere on it folds the section, as pressing its title does -->
  <ContextMenu :items="sections" label="Sections">
    <div
      role="presentation"
      class="flex items-center justify-between p-3 px-5 cursor-pointer hover:bg-neutral-800/60 transition-colors"
      @click="sendCode({ type: 'TOGGLE_PANEL_TERMINAL' })"
    >
      <button
        type="button"
        class="flex items-center gap-1 text-xs font-medium text-neutral-400"
        :aria-expanded="isExpanded"
        @click.stop="sendCode({ type: 'TOGGLE_PANEL_TERMINAL' })"
      >
        <ChevronRight v-if="!isExpanded" class="w-3 h-3" />
        <ChevronDown v-else class="w-3 h-3" />
        TERMINAL
      </button>
      <div role="presentation" class="flex items-center gap-1" @click.stop>
        <RunScriptPopover :scripts="terminalScripts" @run="runScript" @run-new="runScriptInNewTerminal" :save="saveScripts" />
        <button
          @click="stopTerminal"
          class="p-1 hover:bg-neutral-700 rounded transition-colors"
          title="Stop (Ctrl+C)"
          :disabled="!panelTerminalId"
        >
          <Square class="w-3 h-3 text-neutral-400 fill-neutral-400" :class="{ 'opacity-30': !panelTerminalId }" />
        </button>
        <button @click="createTerminal" class="p-1 hover:bg-neutral-700 rounded transition-colors" title="New Terminal">
          <Plus class="w-3.5 h-3.5 text-neutral-400" />
        </button>
        <DropdownMenuRoot>
          <DropdownMenuTrigger as-child>
            <button class="p-1 hover:bg-neutral-700 rounded transition-colors" title="Terminal actions">
              <Ellipsis class="w-3.5 h-3.5 text-neutral-400" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent
              class="min-w-[160px] bg-neutral-900 border border-neutral-700 rounded-md shadow-lg py-1 z-50"
              :side-offset="5"
            >
              <DropdownMenuItem
                v-for="target in terminalTargets"
                :key="target.id"
                :data-terminal-target="target.id"
                @select="createTerminalOn(target.id)"
                class="flex items-center gap-2 px-3 py-2 text-sm transition-colors cursor-pointer text-neutral-200 hover:bg-neutral-800 focus:bg-neutral-800 focus:outline-none"
              >
                <Server :size="16" />
                New Terminal on {{ target.label }}
              </DropdownMenuItem>
              <DropdownMenuItem
                @select="killAllTerminals"
                class="flex items-center gap-2 px-3 py-2 text-sm transition-colors cursor-pointer text-red-400 hover:bg-neutral-800 focus:bg-neutral-800 focus:outline-none"
              >
                <Trash2 :size="16" />
                Kill All Terminals
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenuRoot>
      </div>
    </div>
  </ContextMenu>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ChevronDown, ChevronRight, Ellipsis, Plus, Server, Square, Trash2 } from 'lucide-vue-next';
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui';
import ContextMenu from '@apackdev/ui/design/ContextMenu';
import { useSettings, useState } from '#generated/fe.ts';
import type { TerminalScript } from '../../../be/types.ts';
import { useSectionsMenu } from '../../composables/useSectionsMenu.ts';
import RunScriptPopover from './RunScriptPopover.vue';
import type { TerminalInfo } from './state.ts';

/** The line over the terminals beside the panels, which folds them, runs scripts in them and makes new ones */
const { state: code, send: sendCode, child } = useState('code');
const { state: terminalState, send } = useState(() => child('terminal'));
const isExpanded = computed(() => code.value.data.panelTerminal.isExpanded);
const panelTerminalId = computed(() => code.value.data.panelTerminal.id);
const terminals = computed(() => terminalState.value?.data.terminals ?? []);

const settings = useSettings('code');
const terminalScripts = computed(() => (settings.value.value?.terminalScripts ?? []) as TerminalScript[]);
const terminalTargets = computed(() => settings.value.value?.terminalTargets ?? []);

const sections = useSectionsMenu();

// Actions
const stopTerminal = () => {
  if (!panelTerminalId.value) return;
  send({ type: 'terminal.INPUT', terminalId: panelTerminalId.value, data: '\x03' });
};

const createTerminal = () => {
  send({ type: 'terminal.CREATE' });
  if (!isExpanded.value) {
    sendCode({ type: 'TOGGLE_PANEL_TERMINAL' });
  }
};

/** A terminal somewhere other than this machine: on one of the targets the settings name */
const createTerminalOn = (target: string) => {
  send({ type: 'terminal.CREATE', on: target });
  if (!isExpanded.value) {
    sendCode({ type: 'TOGGLE_PANEL_TERMINAL' });
  }
};

const runScript = (script: TerminalScript) => {
  const hasPanel = panelTerminalId.value && terminals.value.some((t: TerminalInfo) => t.id === panelTerminalId.value);
  if (hasPanel) {
    // Reuse existing panel terminal
    // Ended the way this shell ends a line (X6), which the descriptor carries because a window cannot know
    const submit = terminals.value.find((t: TerminalInfo) => t.id === panelTerminalId.value)?.submit ?? '\n';
    send({ type: 'terminal.INPUT', terminalId: panelTerminalId.value!, data: script.command + submit });
  } else {
    // No panel terminal — create a new one
    send({ type: 'terminal.CREATE', title: script.label, command: script.command });
  }
  if (!isExpanded.value) {
    sendCode({ type: 'TOGGLE_PANEL_TERMINAL' });
  }
};

const runScriptInNewTerminal = (script: TerminalScript) => {
  send({ type: 'terminal.CREATE', title: script.label, command: script.command });
  if (!isExpanded.value) {
    sendCode({ type: 'TOGGLE_PANEL_TERMINAL' });
  }
};

const saveScripts = (scripts: TerminalScript[]) => settings.set({ path: ['terminalScripts'], value: scripts });

const killAllTerminals = () => {
  if (terminals.value.length === 0) return;
  if ((settings.value.value?.confirmTerminalClose ?? true) && !confirm(`Kill all ${terminals.value.length} terminals?`)) return;
  // The copy is the point: `terminals` is a selector over the actor's state and `send` is synchronous, so
  // closing one shortens the array being iterated.
  // oxlint-disable-next-line unicorn/no-useless-spread
  for (const terminal of [...terminals.value]) {
    send({ type: 'terminal.CLOSE', terminalId: terminal.id });
  }
};
</script>
