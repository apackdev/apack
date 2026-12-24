<template>
  <header class="shrink-0">
    <!-- The window is moved by it, but not while a menu is open, which a press on it has to close -->
    <div class="flex h-header items-center gap-1 border-b border-line pl-3 pr-2" :class="!isAnyMenuOpen && 'window-drag'">
      <component :is="icon" :size="16" class="mr-1 shrink-0 text-fg-muted" aria-hidden="true" />
      <h2 class="min-w-0 flex-1 truncate text-sm font-medium text-fg">{{ title }}</h2>
      <BaseDirectoryMenu
        v-if="code.data.baseDirectory"
        :base-directory="code.data.baseDirectory"
        @open-directory="chooseFolder"
        @open-terminal="sendTerminal({ type: 'terminal.CREATE', cwd: code.data.baseDirectory })"
        @open-project-directory="openFolder"
        @refresh="sendExplorer({ type: 'explorer.REFRESH_TREE' })"
      />
      <slot name="actions" />
    </div>

    <nav class="flex items-center justify-end gap-1 border-b border-line px-2 py-1" aria-label="Panels of Code">
      <IconButton
        v-for="{ id, label, icon: symbol } in PANELS"
        :key="id"
        :icon="symbol"
        :label="id === 'commit' && changes > 0 ? `${label} (${changes})` : label"
        :current="code.data.selectedPanel === id"
        @click="send({ type: 'SELECT_PANEL', panel: id })"
      >
        <span
          v-if="id === 'commit' && changes > 0"
          class="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-accent px-0.5 text-2xs font-semibold leading-none text-fg-on-accent"
          aria-hidden="true"
          >{{ changes }}</span
        >
      </IconButton>
    </nav>
  </header>
</template>

<script setup lang="ts">
import { computed, type Component } from 'vue';
import { FolderOpen, GitCommitVertical, GitPullRequest, Search } from 'lucide-vue-next';
import { within } from '@apackdev/state';
import { isAnyMenuOpen } from '@apackdev/sdk/fe';
import IconButton from '@apackdev/ui/design/IconButton';
import { useState } from '#generated/fe.ts';
import type { PanelType } from '../inbox.ts';
import BaseDirectoryMenu from './explorer/components/BaseDirectoryMenu.vue';
import { useOpenFolder } from './useOpenFolder.ts';

/** What stands over each of Code's panels: which it is, the folder it is over, its own buttons, and the way to the others */
defineProps<{ icon: Component; title: string }>();
defineSlots<{ /** What can be done with all that the panel holds */ actions?(): unknown }>();

const { state: code, send, child } = useState('code');
const { send: sendExplorer } = useState(() => child('explorer'));
const { send: sendTerminal } = useState(() => child('terminal'));
const { state: commit } = useState(() => child('commit'));
const { chooseFolder, openFolder } = useOpenFolder();

const PANELS: readonly { id: PanelType; label: string; icon: Component }[] = [
  { id: 'explorer', label: 'Explorer', icon: FolderOpen },
  { id: 'commit', label: 'Source control', icon: GitCommitVertical },
  { id: 'pr', label: 'Pull request', icon: GitPullRequest },
  { id: 'search', label: 'Search', icon: Search },
];

const changes = computed(() => (commit.value && within(commit.value, 'open') ? commit.value.data.files.length : 0));
</script>
