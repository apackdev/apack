<template>
  <span v-if="marks.length > 0" class="flex shrink-0 items-center gap-1">
    <Tooltip v-for="{ about, says, tone, icon, text } in marks" :key="about" :text="says" repeats>
      <span role="img" :aria-label="says" class="inline-flex shrink-0 items-center text-2xs tabular-nums" :class="tone">
        <component :is="icon" v-if="icon" :size="12" aria-hidden="true" />{{ text }}
      </span>
    </Tooltip>
  </span>
</template>

<script setup lang="ts">
import { computed, h, type Component } from 'vue';
import { CircleAlert, CircleCheck, CircleHelp, KeyRound, Pin, PowerOff, ShieldQuestion, Unplug } from 'lucide-vue-next';
import { useNow } from '@apackdev/ui/composables/useNow';
import { dotOf } from '@apackdev/ui/design/dot-of';
import Spinner from '@apackdev/ui/design/Spinner';
import Tooltip from '@apackdev/ui/design/Tooltip';
import type { TerminalStatus } from '#features/terminal/be/types.ts';
import { useState } from '#generated/fe.ts';
import type { TerminalActivity } from './state.ts';
import { statusTitle, statusToShow, whatBecameOf } from './status.ts';

/** What there is to know of a terminal that is not on its screen, beside its name: on its tab and in the list */
const { terminalId } = defineProps<{ terminalId: string }>();

const { child } = useState('code');
const { state } = useState(() => child('terminal'));
const terminal = computed(() => state.value?.data.terminals.find(({ id }) => id === terminalId));
const activity = computed(() => state.value?.data.activity[terminalId]);
const now = useNow();

interface Mark {
  about: 'shell' | 'kept' | 'status' | 'progress' | 'attention';
  /** The whole of it, for whoever points at it or can't see it */
  says: string;
  tone: string;
  icon?: Component;
  text?: string;
}

const dot = dotOf('currentColor');
const STATUSES: Record<TerminalStatus['state'], Pick<Mark, 'icon' | 'tone'>> = {
  idle: { icon: dot, tone: 'text-fg-subtle' },
  working: { icon: () => h(Spinner, { size: 'sm' }), tone: 'text-accent' },
  blocked: { icon: CircleHelp, tone: 'text-warning' },
  done: { icon: CircleCheck, tone: 'text-success' },
  error: { icon: CircleAlert, tone: 'text-danger' },
};
const NEEDS: Record<NonNullable<TerminalStatus['kind']>, Component> = {
  permission: ShieldQuestion,
  question: CircleHelp,
  auth: KeyRound,
};

type Progress = NonNullable<TerminalActivity['progress']>;
const PROGRESS: Record<Progress['state'], Pick<Mark, 'says' | 'tone'>> = {
  running: { says: 'Working', tone: 'text-accent' },
  indeterminate: { says: 'Working', tone: 'text-accent' },
  paused: { says: 'Paused', tone: 'text-warning' },
  error: { says: 'Failed', tone: 'text-danger' },
};

const marks = computed(() => {
  const all: Mark[] = [];
  if (!terminal.value) return all;
  const { exited, kept, statuses } = terminal.value;
  // It is kept for its last output to be read, and would seem to be one that can be typed into
  const gone = whatBecameOf(terminal.value);
  if (gone) all.push({ about: 'shell', says: gone, icon: exited?.unreached ? Unplug : PowerOff, tone: 'text-warning' });
  if (kept) all.push({ about: 'kept', says: 'Keeps running after apack quits', icon: Pin, tone: 'text-fg-subtle' });

  const status = statusToShow(statuses);
  if (status) {
    const { icon, tone } = STATUSES[status.state];
    all.push({
      about: 'status',
      says: statusTitle(status, now.value),
      icon: status.kind ? NEEDS[status.kind] : icon,
      // Anything in a terminal can write one, so what names a program that isn't the one running calls for nobody
      tone: status.confirmed === 'mismatched' ? 'text-fg-subtle' : tone,
    });
  }

  const { progress, notification, bell } = activity.value ?? {};
  if (progress) {
    const { says, tone } = PROGRESS[progress.state];
    const { percent } = progress;
    all.push({
      about: 'progress',
      says: percent === null ? says : `${says}, ${percent}% done`,
      text: percent === null ? '…' : `${percent}%`,
      tone,
    });
  }
  if (notification) {
    const said = [notification.title, notification.body].filter(Boolean).join(' — ');
    all.push({ about: 'attention', says: said, icon: dot, tone: 'text-info' });
  } else if (bell) all.push({ about: 'attention', says: 'Rang the bell', icon: dot, tone: 'text-warning' });
  return all;
});
</script>
