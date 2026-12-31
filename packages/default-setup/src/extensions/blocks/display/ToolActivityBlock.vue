<template>
  <ActivityCard v-model:open="isOpen" :label="title" :icon="Wrench" :busy="state === 'streaming'" :follows="entries.length">
    <template v-if="latest && !isOpen" #about>
      <span class="shrink-0">{{ latest.tool }}</span>
      <span class="truncate font-mono text-fg-subtle" :dir="directionOf(latest.summary)"><bdi>{{ latest.summary }}</bdi></span>
    </template>
    <ul class="py-1">
      <li v-for="(entry, index) in entries" :key="entry.id || index" class="flex items-start gap-2 px-3 py-1 text-xs">
        <span class="flex h-4 shrink-0 items-center">
          <Spinner v-if="entry.status === 'running' && state === 'streaming'" size="sm" label="Running" class="text-fg-muted" />
          <component
            :is="SIGNS[entry.status].icon"
            v-else
            :size="12"
            :class="SIGNS[entry.status].tone"
            role="img"
            :aria-label="SIGNS[entry.status].name"
          />
        </span>
        <span class="w-20 shrink-0 truncate font-mono" :class="wasCutOff(entry) ? 'text-fg-subtle line-through' : 'text-fg'">{{
          entry.tool
        }}</span>
        <div class="min-w-0 flex-1">
          <JsonHoverPopup :value="detailsOf(entry)?.input" :label="entry.tool" width="trigger">
            <p
              class="truncate text-left font-mono"
              :class="wasCutOff(entry) ? 'text-fg-subtle line-through' : 'text-fg-muted'"
              :dir="directionOf(entry.summary)"
            >
              <bdi>{{ entry.summary }}</bdi>
            </p>
          </JsonHoverPopup>
          <JsonHoverPopup
            v-if="entry.outputSummary && entry.status !== 'running'"
            :value="detailsOf(entry)?.output || detailsOf(entry)?.error"
            :label="`${entry.tool} output`"
            width="trigger"
          >
            <p class="truncate text-fg-subtle">{{ entry.outputSummary }}</p>
          </JsonHoverPopup>
        </div>
        <span v-if="entry.durationMs != null" class="shrink-0 tabular-nums text-fg-subtle">{{ formatDuration(entry.durationMs) }}</span>
      </li>
    </ul>
    <template v-if="artifactRef && state !== 'streaming'" #after>
      <div class="border-t border-line p-1">
        <Button variant="ghost" size="sm" :icon="FileDiff" @click="showChanges(artifactRef.artifactId)"
          >View changes ({{ artifactRef.label }})</Button
        >
      </div>
    </template>
  </ActivityCard>
</template>

<script setup lang="ts">
import { sendToSurface } from '#generated/events.ts';
import { useFeature } from '#generated/fe.ts';
import { computed, ref, watch } from 'vue';
import { Ban, Check, CircleAlert, CircleStop, Clock, FileDiff, Wrench } from 'lucide-vue-next';
import JsonHoverPopup from '@apackdev/ui/components/JsonHoverPopup';
import Button from '@apackdev/ui/design/Button';
import Spinner from '@apackdev/ui/design/Spinner';
import { formatDuration } from '@apackdev/ui/format';
import ActivityCard from './ActivityCard.vue';
import type { ToolActivityEntry } from '#features/threads/be/types.ts';
import { labelOf, type ToolsState } from './tool-activity-label.ts';

const props = defineProps<{
  entries: ToolActivityEntry[];
  /** The block's own row, by which the details of its entries are asked for. Without one they show their summaries alone */
  blockId?: string;
  /** What is said of the tools, in place of what their entries come to */
  label?: string;
  state: ToolsState;
  defaultOpen?: boolean;
  /** The changes the turn made to files, shown beside the chat */
  artifactRef?: { artifactId: string; label: string };
  /** Its agent planned as it used them */
  isPlanning?: boolean;
}>();

const SIGNS = {
  /** Of one that waits for the user. The spinner is there for one at work */
  running: { icon: Clock, tone: 'text-fg-muted', name: 'Waiting' },
  ok: { icon: Check, tone: 'text-success', name: 'Done' },
  denied: { icon: Ban, tone: 'text-warning', name: 'Denied' },
  stopped: { icon: CircleStop, tone: 'text-fg-subtle', name: 'Stopped' },
  error: { icon: CircleAlert, tone: 'text-danger', name: 'Failed' },
};
/** Whether it was not done, or not to its end */
const wasCutOff = ({ status }: ToolActivityEntry) => status === 'denied' || status === 'stopped';

/** A path is cut at its start, since its end says which file it is */
const directionOf = (summary: string) => (summary.includes(' ') ? undefined : 'rtl');

const title = computed(() => props.label || labelOf(props.entries, props.state, props.isPlanning));

/** The tool at work, the one that waits before others, or the last one there was */
const latest = computed(() => {
  const left = props.entries.filter(({ status }) => status === 'running');
  return (props.state === 'waiting' ? left[0] : left.at(-1)) ?? props.entries.at(-1);
});

const open = ref(props.defaultOpen);
/** Whether the person opened or closed it, which nothing undoes */
let chosen = false;
const isOpen = computed({
  get: () => open.value,
  set: (next) => {
    chosen = true;
    open.value = next;
  },
});
watch(
  () => props.state,
  (state) => {
    if (state === 'error' && !chosen) open.value = true;
  },
);

/** What each tool was given and gave back, read only while the block is open */
const details = useFeature('threads').view.entryDetails(() => (open.value && props.blockId ? { blockId: props.blockId } : null));
const detailsOf = (entry: ToolActivityEntry) => details.data?.[entry.id];

const showChanges = (artifactId: string) => sendToSurface('threads', { type: 'SELECT_ARTIFACT', artifactId });
</script>
