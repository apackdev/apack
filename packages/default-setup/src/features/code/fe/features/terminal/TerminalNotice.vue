<template>
  <Banner v-if="said" :tone="said.tone">
    {{ said.text }}
    <template v-if="said.offers" #actions>
      <Button v-if="said.offers === 'restart'" size="sm" @click="emit('restart')">Restart</Button>
      <Button v-else-if="said.offers === 'reconnect'" size="sm" @click="emit('reconnect')">Try again</Button>
      <IconButton v-else :icon="X" label="Dismiss" size="sm" class="ml-auto" @click="emit('dismiss')" />
    </template>
  </Banner>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { X } from 'lucide-vue-next';
import type { Read } from '@apackdev/state';
import Banner from '@apackdev/ui/design/Banner';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import type { ShownTerminal, TerminalNews } from '../../utils/terminal-pool.ts';
import type { TerminalInfo } from './state.ts';
import { whatBecameOf } from './status.ts';

/**
 * What there is to know of a terminal beside what is in it: why nothing new appears there, or else what has just happened to
 * it. It takes a line of its own over the terminal, since a new shell writes in the first rows and an old one in the last
 */
const {
  terminalInfo,
  shown,
  of = 'terminal',
} = defineProps<{
  terminalInfo: Read<Pick<TerminalInfo, 'exited' | 'target'>>;
  shown: Readonly<Pick<ShownTerminal, 'undrawn' | 'news'>>;
  /** What it stands over, as it is called here */
  of?: 'terminal' | 'recording';
}>();

const emit = defineEmits<{
  /** Another shell is to take the place of the one that is gone */
  restart: [];
  /** The one that runs is to be drawn after all */
  reconnect: [];
  /** What happened has been read */
  dismiss: [];
}>();

interface Said {
  readonly tone: 'info' | 'warning' | 'danger';
  readonly text: string;
  readonly offers?: 'restart' | 'reconnect' | 'dismiss';
}

const NOT_LOADED: Said = { tone: 'danger', text: "Couldn't load the terminal view. Reload the window to try again." };

const NOT_PASTED: Record<Extract<TerminalNews, { kind: 'not-pasted' }>['why'], string> = {
  'too-large': "Couldn't paste this text. It's too large to paste at once.",
  'clipboard-unread': "Couldn't read the clipboard, so nothing was pasted.",
  'not-taken': "Couldn't paste this text. Try again.",
};

const said = computed((): Said | undefined => {
  const became = whatBecameOf(terminalInfo);
  if (became) return { tone: toneOf(terminalInfo.exited!), text: became, offers: 'restart' };
  if (shown.undrawn === 'not-loaded') return NOT_LOADED;
  // Its shell may still run, and a restart would end what runs in it
  if (shown.undrawn) {
    return { tone: 'danger', text: `The connection to this ${of} was lost. Try again, or reload the window.`, offers: 'reconnect' };
  }
  if (!shown.news) return undefined;
  return shown.news.kind === 'not-pasted'
    ? { tone: 'danger', text: NOT_PASTED[shown.news.why], offers: 'dismiss' }
    : {
        tone: 'info',
        text: `New shell${shown.news.pid === null ? '' : ` (pid ${shown.news.pid})`}. The previous session ended.`,
        offers: 'dismiss',
      };
});

/** A shell that was left, or a place that isn't connected to until it is asked for, is no failure */
function toneOf({ code, unreached }: NonNullable<TerminalInfo['exited']>): Said['tone'] {
  if (unreached) return terminalInfo.target ? 'warning' : 'danger';
  return code === 0 ? 'info' : 'warning';
}
</script>
