<template>
  <div class="flex h-full min-w-0 flex-col overflow-hidden">
    <CodePanelHeader :icon="Search" title="Search" />

    <NoDirectoryState v-if="!folder" />
    <template v-else-if="search">
      <div class="flex shrink-0 flex-col gap-2 border-b border-line p-2">
        <div class="flex items-center gap-0.5">
          <SearchBox
            ref="box"
            label="Search in files"
            :placeholder="`Search in ${lastNameOf(folder)}`"
            :model-value="search.data.query"
            @update:model-value="send({ type: 'search.TYPE', query: $event })"
            @keydown.enter="!$event.isComposing && send({ type: 'search.START' })"
          />
          <IconButton
            v-for="{ option, label, icon } in SWITCHES"
            :key="option"
            size="sm"
            :icon="icon"
            :label="label"
            :pressed="options[option]"
            @click="set({ [option]: !options[option] })"
          />
        </div>
        <div class="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1.5">
          <template v-for="{ option, label, example } in PATTERNS" :key="option">
            <label :for="`${id}-${option}`" class="text-xs text-fg-muted">{{ label }}</label>
            <TextField
              :id="`${id}-${option}`"
              size="sm"
              :label="label"
              hide-label
              :placeholder="example"
              :model-value="options[option]"
              @update:model-value="set({ [option]: $event })"
            />
          </template>
        </div>
      </div>

      <Banner v-if="failure?.kind === 'search'" tone="danger">{{ failure.message }}</Banner>
      <Banner v-else-if="failure" tone="danger">
        Couldn't search: {{ failure.message }}
        <template #actions>
          <Button size="sm" @click="send({ type: 'search.START' })">Try again</Button>
        </template>
      </Banner>
      <Banner v-if="!search.data.isComplete" tone="warning">
        Too many results to show them all. Narrow your search to see the rest.
      </Banner>

      <div v-if="said" class="flex h-7 shrink-0 items-center gap-1 pl-3 pr-2 text-xs text-fg-subtle">
        <span role="status" class="min-w-0 flex-1 truncate">{{ said }}</span>
        <IconButton
          v-if="results.length > 0"
          size="sm"
          :icon="ChevronsDownUp"
          label="Collapse all"
          @click="fold(results.map(({ path }) => path))"
        />
      </div>
      <div ref="list" class="min-h-0 flex-1 overflow-y-auto p-1" @scroll.passive="onScroll">
        <Tree
          v-if="rows.length > 0"
          label="Results"
          :nodes="rows"
          :expanded="expanded"
          :row-height="24"
          :indent="0"
          @update:expanded="setExpanded"
          @open="open"
          @keep="keep"
        >
          <template #icon="{ node: { data } }">
            <component
              :is="iconOfFile(data.path)"
              v-if="data.kind === 'file'"
              :size="14"
              class="shrink-0 text-fg-subtle"
              aria-hidden="true"
            />
            <span v-else class="min-w-6 shrink-0 text-right text-xs tabular-nums text-fg-subtle">{{ data.match.line }}</span>
          </template>
          <template #name="{ node: { name, data } }">
            <span v-if="data.kind === 'file'" class="flex min-w-0 flex-1 items-baseline gap-1.5" :title="data.path">
              <span class="truncate text-fg">{{ name }}</span>
              <!-- Cut at its start, its last names being what tells it from another -->
              <span dir="rtl" class="min-w-0 shrink-[9999] truncate text-xs text-fg-subtle"
                ><span dir="ltr">{{ pathFrom(folder, parentOf(data.path)) }}</span></span
              >
            </span>
            <Highlight
              v-else
              :text="name"
              :ranges="data.ranges"
              class="min-w-0 flex-1 truncate font-mono text-xs"
              :title="data.match.lineText"
            />
          </template>
          <template #after="{ node: { data } }">
            <span v-if="data.kind === 'file'" class="shrink-0 text-xs tabular-nums text-fg-subtle">{{ data.count }}</span>
          </template>
        </Tree>
        <EmptyState v-else-if="!search.data.query" :icon="Search" title="Search in files" text="Find text in the files of this folder." />
        <EmptyState v-else-if="search.at === 'idle' && !failure" :icon="Search" :title="`Nothing matches “${search.data.query}”`" />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useId, useTemplateRef, watch, type Component } from 'vue';
import { CaseSensitive, ChevronsDownUp, Regex, Search, WholeWord } from 'lucide-vue-next';
import { useInfiniteScroll } from '@apackdev/ui/composables/useInfiniteScroll';
import Banner from '@apackdev/ui/design/Banner';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import Highlight from '@apackdev/ui/design/Highlight';
import IconButton from '@apackdev/ui/design/IconButton';
import SearchBox from '@apackdev/ui/design/SearchBox';
import TextField from '@apackdev/ui/design/TextField';
import Tree from '@apackdev/ui/design/Tree';
import { formatCount } from '@apackdev/ui/format';
import { useState } from '#generated/fe.ts';
import { useOpenFile } from '../../composables/useOpenFile.ts';
import { iconOfFile } from '../../utils/file-icons.ts';
import { lastNameOf, parentOf, pathFrom } from '../../utils/file-paths.ts';
import CodePanelHeader from '../CodePanelHeader.vue';
import NoDirectoryState from '../NoDirectoryState.vue';
import { countOf, createRows, type FoundNode } from './rows.ts';
import type { SearchOptions } from './state.ts';

/** Finds a text in the files of the folder that is open */
const { state: code, send: sendCode, child } = useState('code');
const { state: search, send } = useState(() => child('search'));
const openFile = useOpenFile();
const id = useId();

const SWITCHES: readonly { option: 'caseSensitive' | 'wholeWord' | 'useRegex'; label: string; icon: Component }[] = [
  { option: 'caseSensitive', label: 'Match case', icon: CaseSensitive },
  { option: 'wholeWord', label: 'Match whole word', icon: WholeWord },
  { option: 'useRegex', label: 'Use regular expression', icon: Regex },
];
const PATTERNS = [
  { option: 'includePattern', label: 'Include', example: '*.ts, src' },
  { option: 'excludePattern', label: 'Exclude', example: '*.test.ts, dist' },
] as const;

const folder = computed(() => code.value.data.baseDirectory);
const options = computed(() => search.value!.data.options);
const set = (changed: Partial<SearchOptions>) => send({ type: 'search.UPDATE_OPTIONS', options: changed });

const failure = computed(() => search.value?.data.failure);
const results = computed(() => search.value?.data.results ?? []);
/** How far the search is, or what it has found */
const said = computed(() => {
  if (!search.value) return '';
  const files = formatCount(results.value.length, 'file');
  if (search.value.at === 'searching' && search.value.data.hasFound) return `Searching… ${files}`;
  if (search.value.at !== 'idle') return 'Searching…';
  return results.value.length > 0
    ? `${formatCount(
        results.value.reduce((sum, result) => sum + countOf(result), 0),
        'result',
      )} in ${files}`
    : '';
});

/** How many rows are drawn at first, and how many more each time the last of them comes into view */
const PAGE = 300;
const most = ref(PAGE);
const rowsOf = createRows();
const folded = computed(() => new Set(search.value?.data.foldedPaths));
const rows = computed(() => rowsOf(results.value, folded.value, most.value));
const { onScroll } = useInfiniteScroll({
  hasMore: () => results.value.reduce((sum, { path, matches }) => sum + 1 + (folded.value.has(path) ? 0 : matches.length), 0) > most.value,
  loading: () => false,
  onLoadMore: () => {
    most.value += PAGE;
  },
});
const list = useTemplateRef('list');
// What another search has found is looked at from its start
watch(
  () => results.value[0],
  () => {
    most.value = PAGE;
    if (list.value) list.value.scrollTop = 0;
  },
);

const expanded = computed(() => rows.value.filter(({ id: path }) => !folded.value.has(path)).map(({ id: path }) => path));
const fold = (paths: string[]) => send({ type: 'search.SET_FOLDED', paths });
/** The tree knows of the files it shows alone */
function setExpanded(open: readonly string[]) {
  const shown = new Set(rows.value.map(({ id: path }) => path));
  fold(results.value.map(({ path }) => path).filter((path) => (shown.has(path) ? !open.includes(path) : folded.value.has(path))));
}

function open({ data }: FoundNode) {
  if (data.kind !== 'line') return;
  const { line, column, lineText } = data.match;
  openFile(data.path, { at: { line, column, text: lineText } });
}
/** Keeps the tab of a file that was opened as a preview */
function keep({ data }: FoundNode) {
  const tab = code.value.data.tabs.tabs.find((one) => one.kind === 'file' && one.path === data.path);
  if (tab && data.kind === 'line') sendCode({ type: 'KEEP_TAB', id: tab.id });
}

const box = useTemplateRef('box');
/** To write in it, over what it has */
async function write() {
  await nextTick();
  box.value?.focus();
  box.value?.select();
}
onMounted(write);
// The keys for it were pressed while it was shown already
watch(() => code.value.data.searchFocusTrigger, write);
</script>
