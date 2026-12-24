<template>
  <div class="border-l border-line p-1">
    <Tree
      v-model:selection="selection"
      v-model:renaming="renaming"
      label="Terminals"
      :nodes="nodes"
      renamable
      :menu="menuOf"
      @open="({ id }) => sendCode({ type: 'SHOW_TERMINAL', terminalId: id })"
      @rename="({ id }, customTitle) => send({ type: 'terminal.RENAME', terminalId: id, customTitle })"
      @remove="([{ id }]) => closing(id).run()"
    >
      <template #icon="{ node: { data } }">
        <Tooltip v-if="data.isInTab" text="In a tab" side="left" repeats>
          <span role="img" aria-label="In a tab" class="shrink-0"><PanelTop :size="12" /></span>
        </Tooltip>
        <component :is="data.target ? Server : Terminal" v-else :size="12" class="shrink-0 text-fg-subtle" aria-hidden="true" />
      </template>
      <template #name="{ node: { name, data } }">
        <Tooltip :text="data.runs ? `${name} · ${data.runs}` : name" side="left" :repeats="!data.runs">
          <span class="min-w-0 flex-1 truncate text-xs">{{ name }}</span>
        </Tooltip>
        <!-- One that nobody has named, and that says nothing of its folder, is called by its target -->
        <Tooltip v-if="data.target && data.target !== name" :text="`Runs on ${data.target}`" side="left">
          <span class="flex max-w-[45%] shrink-0"><Badge>{{ data.target }}</Badge></span>
        </Tooltip>
      </template>
      <template #after="{ node }">
        <TerminalMarks :terminal-id="node.id" />
        <RowActions :actions="[closing(node.id)]" />
      </template>
    </Tree>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { PanelBottom, PanelTop, PencilLine, RotateCcw, Server, Terminal } from 'lucide-vue-next';
import Badge from '@apackdev/ui/design/Badge';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import Tooltip from '@apackdev/ui/design/Tooltip';
import Tree from '@apackdev/ui/design/Tree';
import { useState } from '#generated/fe.ts';
import RowActions from '../commit/RowActions.vue';
import { nodesOf, type TerminalNode } from './nodes.ts';
import TerminalMarks from './TerminalMarks.vue';
import { useClosing } from './useClosing.ts';

/** Every terminal there is, with what its programs say of themselves. One that is pressed is shown, and has the keys */
const { state: code, send: sendCode, child } = useState('code');
const { state: terminal, send } = useState(() => child('terminal'));
const { closing } = useClosing();
const shown = computed(() => code.value.data.panelTerminal.id);

const places = computed(() => ({ inPanel: shown.value, inTabs: code.value.data.tabs.tabs.map(({ id }) => id) }));
const nodes = computed((before?: TerminalNode[]) => nodesOf(Object.values(terminal.value?.data.terminals ?? {}), places.value, before));

/** The one that is shown, until the person goes to another row */
const selection = ref<readonly string[]>([]);
watch(shown, (id) => (selection.value = id === undefined ? [] : [id]), { immediate: true });
const renaming = ref<string | null>(null);

function menuOf(node: TerminalNode | undefined): MenuItem[] {
  if (!node) return [];
  const { id, data } = node;
  return [
    data.isInTab
      ? { label: 'Move to panel', icon: PanelBottom, run: () => sendCode({ type: 'MOVE_TERMINAL_TO_PANEL', terminalId: id }) }
      : { label: 'Open in tab', icon: PanelTop, run: () => sendCode({ type: 'OPEN_TERMINAL_IN_TAB', terminalId: id }) },
    { label: 'Rename', icon: PencilLine, shortcut: 'f2', run: () => (renaming.value = id) },
    { label: 'Restart terminal', icon: RotateCcw, run: () => send({ type: 'terminal.RESTART', terminalId: id }) },
    { separator: true },
    closing(id),
  ];
}
</script>
