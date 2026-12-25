<template>
  <Menu v-model:open="isOpen" :items="itemsOf" align="end">
    <Button
      variant="ghost"
      size="sm"
      class="min-w-0 !shrink"
      :aria-label="`Folder: ${name}`"
      :title="code.data.baseDirectory"
      @contextmenu.prevent="isOpen = true"
    >
      <span class="truncate">{{ name }}</span>
      <ChevronDown :size="12" class="shrink-0" aria-hidden="true" />
    </Button>
  </Menu>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronDown, Copy, Folder, FolderOpen, RefreshCw, Terminal } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';
import { useState } from '#generated/fe.ts';
import { useProjectItems } from '../composables/useProjectItems.ts';
import { lastNameOf } from '../utils/file-paths.ts';
import { useOpenFolder } from './useOpenFolder.ts';

/** The folder that is open in Code, with the ways to another and what can be done with this one */
const { state: code, child } = useState('code');
const { send: sendExplorer } = useState(() => child('explorer'));
const { send: sendTerminal } = useState(() => child('terminal'));
const { chooseFolder, openFolder } = useOpenFolder();
const { foldersToOpen, itemsFor } = useProjectItems();

const isOpen = ref(false);
const name = computed(() => lastNameOf(code.value.data.baseDirectory));

function itemsOf(): MenuItem[] {
  const folder = code.value.data.baseDirectory;
  return [
    ...foldersToOpen(openFolder),
    { label: 'Open folder…', icon: Folder, run: () => void chooseFolder() },
    { separator: true },
    { label: 'Open terminal here', icon: Terminal, run: () => sendTerminal({ type: 'terminal.CREATE', cwd: folder }) },
    { label: 'Copy path', icon: Copy, run: () => void window.electronAPI?.clipboard.writeText(folder) },
    { label: 'Show in folder', icon: FolderOpen, run: () => void window.electronAPI?.shell.showItemInFolder(folder) },
    { label: 'Refresh', icon: RefreshCw, run: () => sendExplorer({ type: 'explorer.REFRESH_TREE' }) },
    { separator: true },
    ...itemsFor(folder),
  ];
}
</script>
