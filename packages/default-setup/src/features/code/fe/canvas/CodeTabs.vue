<template>
  <TabStrip
    label="Open files"
    :tabs="strip"
    :active="tabs.active"
    :groups="tabs.groups"
    movable
    pinnable
    :renamable="(tab) => tabWith(tab.id)?.kind === 'terminal'"
    :menu="menuOf"
    :close-shortcut="shortcuts['close-tab']"
    @select="(id) => send({ type: 'SELECT_TAB', id })"
    @close="(ids) => send({ type: 'CLOSE_TABS', ids })"
    @keep="(id) => send({ type: 'KEEP_TAB', id })"
    @rename="(terminalId, customTitle) => sendTerminal({ type: 'terminal.RENAME', terminalId, customTitle })"
    @move="(move) => send({ type: 'MOVE_TAB', move })"
    @new-group="(id) => send({ type: 'GROUP_TAB', id })"
    @change-group="(id, change) => send({ type: 'CHANGE_GROUP', id, change })"
    @ungroup="(id) => send({ type: 'UNGROUP_TABS', id })"
  >
    <template #after="{ tab }">
      <TerminalTabBadge v-if="tabWith(tab.id)?.kind === 'terminal'" :terminal-id="tab.id" />
      <Tooltip v-else-if="tabWith(tab.id)?.isBehind" text="Changed on disk">
        <TriangleAlert :size="12" class="shrink-0 text-warning" role="img" aria-label="Changed on disk" />
      </Tooltip>
    </template>
  </TabStrip>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { within } from '@apackdev/state';
import { Copy, FolderOpen, History, PanelBottom, Trash2, TriangleAlert, Undo2, UserPen } from 'lucide-vue-next';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import TabStrip, { type StripTab } from '@apackdev/ui/design/TabStrip';
import Tooltip from '@apackdev/ui/design/Tooltip';
import { useFeature, useState } from '#generated/fe.ts';
import TerminalTabBadge from '../features/terminal/TerminalTabBadge.vue';
import { labelOf } from '../tabs/tabs.ts';
import { iconOfTab } from '../utils/file-icons.ts';

const { state: code, send, child } = useState('code');
const { shortcuts } = useFeature('code');
const { send: sendExplorer } = useState(() => child('explorer'));
const { send: sendTerminal } = useState(() => child('terminal'));
const { state: git, send: sendCommit, child: commitChild } = useState(() => child('commit'));
const { send: sendHistory } = useState(() => commitChild('history'));

const tabs = computed(() => code.value.data.tabs);
const tabWith = (id: string) => tabs.value.tabs.find((tab) => tab.id === id);
const strip = computed(() =>
  tabs.value.tabs.map((tab): StripTab => ({
    ...tab,
    name: labelOf(tab),
    icon: iconOfTab(tab),
    title: 'path' in tab ? tab.path : undefined,
  })),
);

/** A path from the top of the folder, as git names it. One outside it is as it is */
const relativeTo = (folder: string, path: string) => (folder && path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : path);

/** What the strip's own menu doesn't hold: it keeps, renames, pins, groups and closes */
function menuOf({ id }: StripTab): MenuItem[] {
  const tab = tabWith(id);
  const reopen: MenuItem[] =
    tabs.value.closed.length > 0
      ? [{ label: 'Reopen closed tab', icon: Undo2, shortcut: shortcuts['reopen-tab'], run: () => send({ type: 'REOPEN_TAB' }) }]
      : [];
  if (tab?.kind === 'terminal') {
    return [
      { label: 'Move to panel', icon: PanelBottom, run: () => send({ type: 'MOVE_TERMINAL_TO_PANEL', terminalId: id }) },
      { label: 'Kill terminal', icon: Trash2, danger: true, run: () => sendTerminal({ type: 'terminal.CLOSE', terminalId: id }) },
      ...reopen,
    ];
  }
  return tab?.kind === 'file' ? [...menuOfFile(tab.path), ...reopen] : reopen;
}

function menuOfFile(path: string): MenuItem[] {
  const named = relativeTo(code.value.data.baseDirectory, path);
  const isBlamed = Boolean(git.value && within(git.value, 'open') && git.value.data.blame?.path === named);
  return [
    { label: 'Copy relative path', icon: Copy, run: () => void window.electronAPI?.clipboard.writeText(named) },
    {
      label: 'Reveal in explorer',
      icon: FolderOpen,
      run: () => {
        send({ type: 'SELECT_PANEL', panel: 'explorer' });
        sendExplorer({ type: 'explorer.REVEAL_IN_TREE', path });
      },
    },
    {
      label: 'File history',
      icon: History,
      run: () => {
        sendHistory({ type: 'SHOW_FILE_HISTORY', path: named });
        send({ type: 'SELECT_PANEL', panel: 'commit' });
      },
    },
    {
      label: isBlamed ? 'Hide blame' : 'Blame',
      icon: UserPen,
      run: () => sendCommit(isBlamed ? { type: 'commit.CLEAR_BLAME' } : { type: 'commit.SHOW_BLAME', path: named }),
    },
  ];
}
</script>
