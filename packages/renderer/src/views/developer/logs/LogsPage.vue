<template>
  <div class="flex min-h-0 flex-col">
    <div class="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-3 py-1.5">
      <Segmented v-model="log" label="Log" hide-label size="sm" :options="LOGS" />
      <SearchBox
        v-model="text"
        class="max-w-72"
        label="Find lines"
        placeholder="Find lines: words, -without, source:word"
        size="sm"
        :loading="page.status === 'loading'"
      />
      <Segmented v-model="level" label="Level" hide-label size="sm" :options="levels" />
      <Popover label="Sources to leave out" content-class="w-80 p-3">
        <template #trigger>
          <Button variant="ghost" size="sm" :icon="EyeOff">{{
            hidden.length === 0 ? 'Sources' : `${formatCount(hidden.length)} left out`
          }}</Button>
        </template>
        <TagField
          v-model="hidden"
          label="Leave out"
          allow-new
          placeholder="A source, or debug.*"
          hint="What these log is not shown. * stands for anything."
          :options="page.data?.sources.map(({ name }) => ({ name }))"
        />
      </Popover>
      <span class="flex-1" />
      <Button v-if="after !== undefined" variant="ghost" size="sm" :icon="History" @click="after = undefined">Show earlier lines</Button>
      <Button v-else variant="ghost" size="sm" :icon="Eraser" :disabled="!lines.length" @click="clear">Clear</Button>
      <Button variant="ghost" size="sm" :icon="Copy" :disabled="!lines.length" @click="copyLines">Copy</Button>
      <IconButton :icon="FolderOpen" label="Show the file" size="sm" :disabled="!page.data" @click="showFile" />
    </div>

    <EmptyState v-if="page.error" class="flex-1" title="The log can't be read" :text="page.error" />
    <div v-else-if="!page.data" class="flex flex-1 items-center justify-center text-fg-subtle"
      ><Spinner size="lg" label="Reading the log"
    /></div>
    <EmptyState
      v-else-if="page.data.total === 0"
      class="flex-1"
      :title="after === undefined ? 'Nothing was logged yet' : 'Nothing was logged since'"
      text="What is logged from now on is shown here as it comes."
    />
    <EmptyState v-else-if="lines.length === 0" class="flex-1" :title="nothing">
      <Button v-if="isLookingFor" @click="showEvery">Show every line</Button>
      <Button v-else @click="hidden = []">Leave nothing out</Button>
    </EmptyState>
    <ContextMenu v-else :items="menuOf" label="Actions for this line">
      <div class="min-h-0 flex-1 overflow-y-auto" @scroll="onScroll">
        <!-- The list hears the keys of the buttons in it -->
        <ol ref="list" role="presentation" @keydown="move" @focusin="onFocus">
          <template v-for="(line, index) in lines" :key="line.id">
            <LogRow
              :line="line"
              data-row
              :filter="filter"
              :is-open="open.has(line.id)"
              :is-tab-stop="index === tabStop"
              @toggle="open.has(line.id) ? open.delete(line.id) : open.add(line.id)"
            />
            <li v-if="isStart(index)" class="flex items-center gap-2 border-b border-line px-3 py-1 text-xs text-fg-subtle">
              <ArrowUp :size="12" aria-hidden="true" /> apack was started again
            </li>
          </template>
        </ol>
        <p v-if="page.data.matching > lines.length" class="px-3 py-3 text-center text-xs text-fg-subtle">
          The newest {{ formatCount(lines.length) }} of {{ formatCount(page.data.matching, 'line') }}.
          {{ limit < MOST ? '' : 'Look for something to see older ones.' }}
        </p>
      </div>
    </ContextMenu>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue';
import { ArrowUp, Braces, Copy, Eraser, EyeOff, Filter, FolderOpen, History } from 'lucide-vue-next';
import {
  HOST,
  LOG_FIELDS,
  LOG_LEVELS,
  parseFilter,
  type DeveloperFeature,
  type LogLine,
  type LogName,
  type LogRequest,
} from '@apackdev/host/fe';
import { surfaceStorage, useFeature, useSurfaceDraft } from '@apackdev/sdk/fe';
import { useDebounce } from '@apackdev/ui/composables/useDebounce';
import { useInfiniteScroll } from '@apackdev/ui/composables/useInfiniteScroll';
import Button from '@apackdev/ui/design/Button';
import ContextMenu from '@apackdev/ui/design/ContextMenu';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import Popover from '@apackdev/ui/design/Popover';
import SearchBox from '@apackdev/ui/design/SearchBox';
import Segmented from '@apackdev/ui/design/Segmented';
import Spinner from '@apackdev/ui/design/Spinner';
import TagField from '@apackdev/ui/design/TagField';
import { formatCount } from '@apackdev/ui/format';
import { copyText } from '../copy-text.ts';
import { useRowKeys } from '../row-keys.ts';
import { lineText } from './line-text.ts';
import LogRow from './LogRow.vue';

type Level = (typeof LOG_LEVELS)[number];

/** How many lines are shown at first, how many more at the end of them, and how many at most */
const FIRST = 300;
const MORE = 700;
const MOST = 5_000;

const LOGS: { value: LogName; label: string }[] = [
  { value: 'app', label: 'App' },
  { value: 'window', label: 'Windows' },
  { value: 'main', label: 'Main process' },
];
const LEVEL_NAMES: Record<Level, string> = { error: 'Errors', warn: 'Warnings', info: 'Info', debug: 'Debug' };

// What a person looks for is there again when they are back on the page
const log = useSurfaceDraft<LogName>(HOST.developer, 'log', 'app');
const text = useSurfaceDraft(HOST.developer, 'log:text', '');
const level = useSurfaceDraft<Level | 'all'>(HOST.developer, 'log:level', 'all');
/** Nothing older is shown: the page was cleared then */
const after = useSurfaceDraft<number | undefined>(HOST.developer, 'log:after', undefined);

const storage = surfaceStorage(HOST.developer);
/** The sources left out, for good. What the app says of every message it delivers is too much to be shown unasked */
const hidden = ref<string[]>(JSON.parse(storage.get('hidden-sources') ?? '["app-events"]') as string[]);
watch(hidden, (now) => storage.set('hidden-sources', JSON.stringify(now)));

const lookedFor = ref(text.value);
const { debounced: look } = useDebounce((words: string) => {
  lookedFor.value = words;
}, 200);
watch(text, look);
const filter = computed(() => parseFilter(lookedFor.value, LOG_FIELDS));

const limit = ref(FIRST);
watch([log, lookedFor, level, after], () => {
  limit.value = FIRST;
});

const { view } = useFeature<DeveloperFeature>(HOST.developer);
const page = view.log(
  (): LogRequest => ({
    log: log.value,
    limit: limit.value,
    ...(level.value !== 'all' && { levels: [level.value] }),
    ...(lookedFor.value.trim() && { text: lookedFor.value }),
    ...(hidden.value.length > 0 && { hidden: hidden.value }),
    ...(after.value !== undefined && { after: after.value }),
  }),
  { keepPrevious: true },
);
/** A line never changes, so each stays the object it was at first: what comes in is drawn, and nothing else again */
let known = new Map<string, LogLine>();
const lines = computed(() => {
  const now = (page.data?.lines ?? []).map((line) => known.get(line.id) ?? line);
  known = new Map(now.map((line) => [line.id, line]));
  return now;
});

const levels = computed(() => {
  const counts = page.data?.levels;
  const labelOf = (name: string, count: number | undefined) => (count === undefined ? name : `${name} ${formatCount(count)}`);
  const all = counts && Object.values(counts).reduce((sum, count) => sum + count, 0);
  return [
    { value: 'all' as const, label: labelOf('All', all) },
    ...LOG_LEVELS.map((value) => ({ value, label: labelOf(LEVEL_NAMES[value], counts?.[value]) })),
  ];
});

const isLookingFor = computed(() => lookedFor.value.trim() !== '' || level.value !== 'all' || after.value !== undefined);
/** Why there is no line, where there are some that aren't shown */
const nothing = computed(() => {
  if (lookedFor.value.trim()) return `Nothing matches “${lookedFor.value.trim()}”`;
  return isLookingFor.value ? 'There are none' : 'All of it is left out';
});
function showEvery() {
  text.value = lookedFor.value = '';
  level.value = 'all';
  after.value = undefined;
}

const { onScroll } = useInfiniteScroll({
  hasMore: () => limit.value < MOST && (page.data?.matching ?? 0) > lines.value.length,
  loading: () => page.status === 'loading',
  onLoadMore: () => {
    limit.value += MORE;
  },
  threshold: 400,
});

const list = useTemplateRef<HTMLElement>('list');
const { rowOf, tabStop, onFocus, move } = useRowKeys(list, () => lines.value.length, 'button[aria-expanded]');
const open = ref(new Set<string>());

/** Whether the line under this one is from an earlier start of the app */
const isStart = (index: number) => {
  const [run, before] = [lines.value[index]?.run, lines.value[index + 1]?.run];
  return run !== undefined && before !== undefined && run !== before;
};

function menuOf(clicked: Element): MenuItem[] {
  const line = lines.value[rowOf(clicked) ?? -1];
  if (!line) return [];
  const { source } = line;
  return [
    { label: 'Copy the line', icon: Copy, run: () => void copyText(lineText(line), 'the line') },
    { label: 'Copy as JSON', icon: Braces, run: () => void copyText(lineJson(line), 'the line as JSON') },
    ...(source === undefined
      ? []
      : ([
          { separator: true },
          { label: `Show only ${source}`, icon: Filter, run: () => (text.value = `source:"${source}"`) },
          { label: `Leave out ${source}`, icon: EyeOff, run: () => (hidden.value = [...new Set([...hidden.value, source])]) },
        ] satisfies MenuItem[])),
  ];
}

/** A line as it was logged. Which line of the page it is says nothing elsewhere */
const lineJson = (line: LogLine) =>
  JSON.stringify({ ...line, id: undefined, at: line.at === undefined ? undefined : new Date(line.at).toISOString() }, null, 2);

const clear = () => (after.value = Date.now());
// As the file has them: the oldest first
const copyLines = () => copyText(lines.value.toReversed().map(lineText).join('\n'), formatCount(lines.value.length, 'line'));
const showFile = () => void window.electronAPI?.shell.showItemInFolder(page.data!.file);
</script>
