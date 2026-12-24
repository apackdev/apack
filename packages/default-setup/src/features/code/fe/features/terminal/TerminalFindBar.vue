<template>
  <FindBar
    v-if="shown.finding"
    ref="bar"
    label="Find in terminal"
    class="w-96 max-w-full rounded-lg border border-line-strong bg-overlay p-1 shadow-popover"
    newest-first
    :model-value="shown.finding.text"
    :match-case="shown.finding.matchCase"
    :of="shown.found?.total"
    :at="shown.found?.current"
    :more="shown.found?.more"
    :none="shown.found?.more ? 'None in recent output' : undefined"
    @update:model-value="look({ text: $event })"
    @update:match-case="look({ matchCase: $event })"
    @step="terminal?.stepTo($event)"
    @close="close"
  />
</template>

<script setup lang="ts">
import { nextTick, useTemplateRef } from 'vue';
import FindBar from '@apackdev/ui/design/FindBar';
import type { ShownTerminal, Sought, TerminalAttachment } from '../../utils/terminal-pool.ts';

/** Finds words in what a terminal has printed. What is looked for is the terminal's, so it is still there after another tab */
const { shown, terminal } = defineProps<{ shown: Readonly<ShownTerminal>; terminal: TerminalAttachment | null }>();

const bar = useTemplateRef('bar');

const look = (changed: Partial<Sought>) => terminal?.find({ text: '', matchCase: false, ...shown.finding, ...changed });

function close() {
  terminal?.find(null);
  terminal?.focus();
}

defineExpose({
  /** To write in it, over what it has. It is opened where it isn't open yet */
  async open() {
    if (!shown.finding) look({});
    await nextTick();
    bar.value?.focus();
  },
});
</script>
