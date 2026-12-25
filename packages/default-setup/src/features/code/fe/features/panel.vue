<template>
  <div class="flex flex-col h-full">
    <div ref="shown" class="flex-1 overflow-hidden">
      <ExplorerPanel v-if="code.data.selectedPanel === 'explorer'" />

      <SearchPanel v-else-if="code.data.selectedPanel === 'search'" />

      <CommitPanel v-else-if="code.data.selectedPanel === 'commit'" />

      <PullRequestPanel v-else-if="code.data.selectedPanel === 'pr'" />
    </div>

    <PanelResizer
      v-if="code.data.panelTerminal.isExpanded"
      orientation="vertical"
      label="Resize the terminals"
      subtle
      @resize="onTerminalResize"
      @click="send({ type: 'TOGGLE_PANEL_TERMINAL' })"
    />

    <PanelTerminalSection :height="terminalHeight" />
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref, useTemplateRef, watch } from 'vue';
import PanelResizer from '@apackdev/ui/design/PanelResizer';
import { useState } from '#generated/fe.ts';
import CommitPanel from './commit/CommitPanel.vue';
import ExplorerPanel from './explorer/ExplorerPanel.vue';
import PullRequestPanel from './pull-request/PullRequestPanel.vue';
import SearchPanel from './search/SearchPanel.vue';
import PanelTerminalSection from './terminal/PanelTerminalSection.vue';

/** What Code has beside its tabs: the panel that is chosen, over the terminals */
const { state: code, send } = useState('code');

const shown = useTemplateRef('shown');
// The buttons that choose a panel are a part of each, so the one that was pressed goes with its panel: the one in its place
// has the focus then, which the box of the search takes from it
watch(
  () => code.value.data.selectedPanel,
  async () => {
    if (!shown.value?.querySelector('nav')?.contains(document.activeElement)) return;
    await nextTick();
    shown.value?.querySelector<HTMLElement>('nav [aria-current]')?.focus();
  },
);

const MIN_TERMINAL_HEIGHT = 100;
const MAX_TERMINAL_HEIGHT = 600;
const terminalHeight = ref(256);

const onTerminalResize = (delta: number) => {
  // Negative delta = dragging up = taller terminal
  terminalHeight.value = Math.max(MIN_TERMINAL_HEIGHT, Math.min(MAX_TERMINAL_HEIGHT, terminalHeight.value - delta));
};
</script>
