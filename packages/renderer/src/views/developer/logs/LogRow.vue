<template>
  <li class="border-b border-line text-sm" :class="isOpen && 'bg-raised'">
    <!-- A press anywhere on the line opens it, as the button at its end does -->
    <div role="presentation" class="flex cursor-default items-start gap-2 px-3 py-1 hover:bg-hover" @click="openPressed">
      <component
        :is="LEVELS[line.level].icon"
        :size="14"
        class="mt-0.5 shrink-0"
        :class="LEVELS[line.level].tone"
        :aria-label="line.level"
        role="img"
      />
      <time
        v-if="line.at !== undefined"
        class="mt-0.5 shrink-0 text-xs tabular-nums text-fg-subtle"
        :datetime="new Date(line.at).toISOString()"
        >{{ lineTime(line.at) }}</time
      >
      <p class="min-w-0 flex-1 whitespace-pre-wrap break-words text-fg" :class="!isOpen && 'line-clamp-3'">
        <Highlight :text="line.message" :ranges="filterMatches(filter, line.message)" />
      </p>
      <span v-if="line.source" class="mt-0.5 max-w-60 shrink-0 truncate font-mono text-xs text-fg-muted" :title="line.source">
        <Highlight :text="line.source" :ranges="filterMatches(filter, line.source, 'source')" />
      </span>
      <button
        type="button"
        class="mt-0.5 shrink-0 rounded text-fg-subtle"
        aria-label="What was logged with it"
        :aria-expanded="isOpen"
        :tabindex="isTabStop ? 0 : -1"
        @click.stop="emit('toggle')"
      >
        <ChevronRight :size="14" class="transition-transform duration-fast" :class="isOpen && 'rotate-90'" aria-hidden="true" />
      </button>
    </div>

    <div v-if="isOpen" class="space-y-2 pb-3 pl-9 pr-8">
      <p class="text-xs text-fg-subtle">
        {{ line.at === undefined ? 'It does not say when' : new Date(line.at).toLocaleString() }}
        <template v-if="line.source"> from <span class="font-mono">{{ line.source }}</span></template>
      </p>
      <p v-if="line.isPartial" class="text-xs text-warning">apack was stopped while it wrote this line, so the rest of it is missing.</p>
      <pre v-if="line.stack" class="whitespace-pre-wrap break-words font-mono text-xs text-fg-muted">{{ line.stack }}</pre>
      <pre v-if="typeof line.data === 'string'" class="whitespace-pre-wrap break-words font-mono text-xs text-fg-muted">{{
        line.data
      }}</pre>
      <DataRenderer v-else-if="line.data !== undefined" :data="line.data" />
      <p v-if="line.size !== undefined" class="text-xs text-fg-subtle">
        Only the start of each part is shown. The file has all {{ formatCount(line.size, 'character') }} of it.
      </p>
    </div>
  </li>
</template>

<script setup lang="ts">
import { Bug, ChevronRight, CircleAlert, Info, TriangleAlert } from 'lucide-vue-next';
import { filterMatches, type LogLine, type TextFilter } from '@apackdev/host/fe';
import DataRenderer from '@apackdev/ui/components/DataRenderer';
import Highlight from '@apackdev/ui/design/Highlight';
import { formatCount } from '@apackdev/ui/format';
import { lineTime } from './line-text.ts';

defineProps<{
  line: LogLine;
  /** What was looked for, to be marked */
  filter: TextFilter;
  isOpen: boolean;
  isTabStop: boolean;
}>();
const emit = defineEmits<{ toggle: [] }>();

const LEVELS = {
  error: { icon: CircleAlert, tone: 'text-danger' },
  warn: { icon: TriangleAlert, tone: 'text-warning' },
  info: { icon: Info, tone: 'text-info' },
  debug: { icon: Bug, tone: 'text-fg-subtle' },
};

function openPressed() {
  // Text was marked, to be copied
  if (window.getSelection()?.isCollapsed !== false) emit('toggle');
}
</script>
