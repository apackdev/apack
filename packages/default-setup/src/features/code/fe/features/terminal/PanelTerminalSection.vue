<template>
  <section class="shrink-0 border-t border-line" aria-label="Terminal">
    <TerminalsLine />

    <div v-if="isExpanded" class="flex overflow-hidden" :style="{ height: `${height}px` }">
      <div class="min-w-0 flex-1">
        <TerminalHost v-if="drawn" ref="terminal" :key="drawn.id" :terminal-info="drawn" />
        <div v-else class="flex h-full items-center justify-center text-xs text-fg-subtle">No terminal selected</div>
      </div>
      <template v-if="terminals.length > 0">
        <PanelResizer orientation="horizontal" label="Resize the list of terminals" subtle @resize="resizeList" @keydown="resizeByKey" />
        <TerminalList class="shrink-0 overflow-y-auto" :style="{ width: `${listWidth}px` }" />
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue';
import PanelResizer from '@apackdev/ui/design/PanelResizer';
import { useState } from '#generated/fe.ts';
import TerminalHost from './TerminalHost.vue';
import TerminalList from './TerminalList.vue';
import TerminalsLine from './TerminalsLine.vue';

/** The terminals under every panel of Code: their line, and while it is open the one that is chosen beside the list of all */
const { height = 256 } = defineProps<{ height?: number }>();

const { state: code, child } = useState('code');
const { state: terminal } = useState(() => child('terminal'));
const isExpanded = computed(() => code.value.data.panelTerminal.isExpanded);
const terminals = computed(() => terminal.value?.data.terminals ?? []);
const drawn = computed(() => terminals.value.find(({ id }) => id === code.value.data.panelTerminal.id));

const NARROWEST = 80;
const WIDEST = 300;
const listWidth = ref(125);
const setListWidth = (to: number) => {
  listWidth.value = Math.max(NARROWEST, Math.min(WIDEST, to));
};

const host = useTemplateRef('terminal');
let frame = 0;
/** The terminal follows the edge frame by frame: what watches its size is a layout behind, which is seen while one drags */
function resizeList(by: number) {
  setListWidth(listWidth.value - by);
  frame ||= requestAnimationFrame(() => {
    frame = 0;
    host.value?.refit();
  });
}

function resizeByKey(event: KeyboardEvent) {
  const width = { Home: NARROWEST, End: WIDEST }[event.key];
  if (width === undefined) return;
  event.preventDefault();
  setListWidth(width);
}
</script>
