<template>
  <ContextMenu :items="sections" label="Sections" :disabled="code.data.selectedPanel !== 'commit'">
    <Disclosure class="px-1.5 py-1" label="Terminal" heading :open="isOpen" @update:open="fold">
      <template #beside>
        <RunScriptPopover
          :scripts="settings?.terminalScripts ?? []"
          :save="(value) => set({ path: ['terminalScripts'], value })"
          @run="run"
          @run-new="runInNew"
        />
        <IconButton
          :icon="Square"
          label="Stop"
          shortcut="ctrl+c"
          size="sm"
          :disabled="!shown || shown.exited !== undefined"
          @click="shown && type(shown, '\x03')"
        />
        <IconButton :icon="Plus" label="New terminal" size="sm" @click="send({ type: 'terminal.CREATE' })" />
        <Menu :items="actions" align="end"><IconButton :icon="Ellipsis" label="More actions" size="sm" /></Menu>
      </template>
    </Disclosure>
  </ContextMenu>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Ellipsis, Plus, Server, Square, X } from 'lucide-vue-next';
import type { Read } from '@apackdev/state';
import ContextMenu from '@apackdev/ui/design/ContextMenu';
import Disclosure from '@apackdev/ui/design/Disclosure';
import IconButton from '@apackdev/ui/design/IconButton';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';
import { nameOfTerminal } from '#features/terminal/terminal-name.ts';
import { useSettings, useState } from '#generated/fe.ts';
import type { TerminalScript } from '../../../be/types.ts';
import { useSectionsMenu } from '../../composables/useSectionsMenu.ts';
import { confirmClose } from './closing.ts';
import RunScriptPopover from './RunScriptPopover.vue';
import type { TerminalInfo } from './state.ts';

/** The line over the terminals, under every panel of Code: it folds them, runs scripts in them and makes new ones */
const { state: code, send: sendCode, child } = useState('code');
const { state: terminal, send } = useState(() => child('terminal'));
const { value: settings, set } = useSettings('code');
const isOpen = computed(() => code.value.data.panelTerminal.isExpanded);
const terminals = computed(() => terminal.value?.data.terminals ?? []);
const shown = computed(() => terminals.value.find(({ id }) => id === code.value.data.panelTerminal.id));

/** The parts of source control, which end here: while it is the panel above, this line says too which of them are shown */
const sections = useSectionsMenu();

const fold = () => sendCode({ type: 'TOGGLE_PANEL_TERMINAL' });

const type = ({ id }: Read<TerminalInfo>, data: string) => send({ type: 'terminal.INPUT', terminalId: id, data });

/** In the terminal that is shown, if there is one. The keys stay where they are: who starts a server goes on writing */
function run(script: TerminalScript) {
  if (!shown.value) return runInNew(script);
  type(shown.value, script.command + shown.value.submit);
  if (!isOpen.value) fold();
}
const runInNew = ({ label, command }: TerminalScript) => send({ type: 'terminal.CREATE', title: label, command });

const asks = computed(() => settings.value?.confirmTerminalClose !== false);
const actions = computed((): MenuItem[] => [
  ...(settings.value?.terminalTargets ?? []).map(({ id, label }) => ({
    label: `New terminal on ${label}`,
    icon: Server,
    run: () => send({ type: 'terminal.CREATE', on: id }),
  })),
  {
    label: `Close all terminals${asks.value ? '…' : ''}`,
    icon: X,
    danger: true,
    disabled: terminals.value.length === 0,
    run: () => void closeAll(),
  },
]);

/** Those there are as it is chosen: one that comes while the person is asked was no part of the question */
async function closeAll() {
  const all = terminals.value;
  if (asks.value && !(await confirmClose(...all.map(nameOfTerminal)))) return;
  for (const { id } of all) send({ type: 'terminal.CLOSE', terminalId: id });
}
</script>
