<template>
  <ContextMenu :items="menuItems" :label="`Actions for the recording of ${nameOfTerminal(terminalInfo)}`">
    <!-- eslint-disable-next-line vuejs-accessibility/no-static-element-interactions -- Escape, whatever in it has the focus -->
    <section
      :aria-label="`Recording of ${nameOfTerminal(terminalInfo)}`"
      class="absolute inset-0 z-panel flex flex-col bg-surface"
      @keydown.esc="close"
    >
      <TerminalNotice
        of="recording"
        :terminal-info="{}"
        :shown="shown"
        @reconnect="attachment?.reconnect()"
        @dismiss="attachment?.dismissNews()"
      />
      <div class="relative min-h-0 flex-1 px-2 py-1">
        <!-- No program takes Tab here, so it goes on to what is under the recording -->
        <div ref="container" class="h-full" @keydown.capture.tab.stop></div>
        <div class="pointer-events-none absolute inset-x-2 top-2 z-panel flex flex-col items-end">
          <TerminalFindBar ref="findBar" class="pointer-events-auto" :shown="shown" :terminal="attachment" />
        </div>
      </div>
      <div class="flex items-center gap-3 border-t border-line px-3 py-2">
        <History :size="14" class="shrink-0 text-fg-subtle" aria-hidden="true" />
        <Slider
          ref="slider"
          class="flex-1"
          hide-label
          label="Time in the recording"
          :min="oldest"
          :max="recording.last"
          :step="step"
          :model-value="recording.at"
          :format="timeOf"
          @update:model-value="send({ type: 'terminal.REWIND_SEEK', at: $event })"
        />
        <Button size="sm" variant="outline" @click="close">Back to now</Button>
      </div>
    </section>
  </ContextMenu>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, shallowRef, useTemplateRef } from 'vue';
import { Copy, History, Search, TextSelect } from 'lucide-vue-next';
import type { Read } from '@apackdev/state';
import Button from '@apackdev/ui/design/Button';
import ContextMenu from '@apackdev/ui/design/ContextMenu';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import Slider from '@apackdev/ui/design/Slider';
import { formatTime } from '@apackdev/ui/format';
import { useState } from '#generated/fe.ts';
import { nameOfTerminal } from '#features/terminal/terminal-name.ts';
import { inGroups } from '../../utils/menu-groups.ts';
import { FIND_SHORTCUT, terminalPool, type TerminalAttachment } from '../../utils/terminal-pool.ts';
import type { TerminalInfo, TerminalRewindView } from './state.ts';
import TerminalFindBar from './TerminalFindBar.vue';
import TerminalNotice from './TerminalNotice.vue';

/**
 * A terminal's recording, looked back through for as long as this is mounted, over the terminal it is of. It is a session of
 * its own with no shell in it, so nothing that is typed here reaches the one that runs on underneath
 */
const { terminalInfo, recording } = defineProps<{ terminalInfo: TerminalInfo; recording: Read<TerminalRewindView> }>();

const { child } = useState('code');
const { send } = useState(() => child('terminal'));

// No terminal is called so. A recording is on this machine, wherever the terminal it is of runs
const id = `rewind:${recording.session}` as TerminalInfo['id'];
const shown = terminalPool.ensure(
  { ...terminalInfo, id, session: recording.session, exited: undefined, target: undefined },
  { isRecording: true },
);
const container = useTemplateRef('container');
const findBar = useTemplateRef('findBar');
const slider = useTemplateRef('slider');
const attachment = shallowRef<TerminalAttachment | null>(null);
onMounted(() => {
  attachment.value = terminalPool.attach(id, container.value!, { onFind: () => void findBar.value?.open() });
  slider.value?.focus();
});

const close = () => send({ type: 'terminal.REWIND_CLOSE', session: recording.session });
// A recording that nobody looks at is closed. Where this goes because it was, there is nothing left to close
onBeforeUnmount(() => {
  terminalPool.dispose(id);
  close();
});

/** What an arrow key moves by: a thousandth of it, counted back from its end, which can so be gone to */
const step = Math.max(1, Math.ceil((recording.last - recording.first) / 1000));
const oldest = recording.last - Math.ceil((recording.last - recording.first) / step) * step;
const timeOf = (at: number) => formatTime(at, { seconds: true });

const menuItems = (): MenuItem[] =>
  inGroups(
    [
      ...(shown.hasSelection ? [{ label: 'Copy', icon: Copy, run: () => void attachment.value?.copy() }] : []),
      { label: 'Select all', icon: TextSelect, run: () => attachment.value?.selectAll() },
    ],
    [{ label: 'Find…', icon: Search, shortcut: FIND_SHORTCUT, run: () => void findBar.value?.open() }],
    [{ label: 'Back to now', icon: History, run: close }],
  );
</script>
