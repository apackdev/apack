<template>
  <div class="flex flex-col h-full">
    <!-- Header -->
    <CodePanelHeader :icon="Search" title="Search"> </CodePanelHeader>

    <!-- Show only error if no directory selected -->
    <NoDirectoryState v-if="!baseDirectory" />

    <!-- Show normal UI only when directory is selected -->
    <template v-else>
      <!-- Search Input Section -->
      <div class="p-4 border-b border-neutral-800 bg-neutral-800/50">
        <!-- Search Input with Inline Filters -->
        <div class="flex items-stretch mb-3 overflow-hidden border rounded bg-neutral-900 border-neutral-700 focus-within:border-blue-500">
          <input
            ref="searchInput"
            v-model="searchQuery"
            @keyup.enter="performSearch"
            @input="performSearch"
            type="text"
            aria-label="Search in files"
            :placeholder="searchPlaceholder"
            class="flex-1 px-3 py-1.5 text-sm bg-transparent border-none outline-none text-neutral-100 placeholder-neutral-500"
          />
          <div class="flex items-stretch">
            <button
              type="button"
              :aria-pressed="search?.data.searchOptions.caseSensitive ?? false"
              @click="toggleOption('caseSensitive')"
              :class="[
                'px-2 py-1.5 text-xs transition-colors border-r border-l border-neutral-700',
                search?.data.searchOptions.caseSensitive ? 'bg-blue-600 text-white' : 'text-neutral-400 hover:bg-neutral-700',
              ]"
              title="Match Case"
              aria-label="Match Case"
            >
              Aa
            </button>
            <button
              type="button"
              :aria-pressed="search?.data.searchOptions.wholeWord ?? false"
              @click="toggleOption('wholeWord')"
              :class="[
                'px-2 py-1.5 text-xs transition-colors border-r border-neutral-700',
                search?.data.searchOptions.wholeWord ? 'bg-blue-600 text-white' : 'text-neutral-400 hover:bg-neutral-700',
              ]"
              title="Match Whole Word"
              aria-label="Match Whole Word"
            >
              ab
            </button>
            <button
              type="button"
              :aria-pressed="search?.data.searchOptions.useRegex ?? false"
              @click="toggleOption('useRegex')"
              :class="[
                'px-2 py-1.5 text-xs transition-colors',
                search?.data.searchOptions.useRegex ? 'bg-blue-600 text-white' : 'text-neutral-400 hover:bg-neutral-700',
              ]"
              title="Use Regular Expression"
              aria-label="Use Regular Expression"
            >
              .*
            </button>
          </div>
        </div>

        <!-- Include/Exclude Patterns -->
        <div class="space-y-2">
          <div class="flex items-center gap-2">
            <label :for="includeId" class="w-20 text-xs text-neutral-400">Include:</label>
            <input
              :id="includeId"
              v-model="includePattern"
              @change="performSearch"
              type="text"
              placeholder="e.g., *.ts, *.vue"
              class="flex-1 px-2 py-1 text-xs border rounded bg-neutral-900 border-neutral-700 text-neutral-100 placeholder-neutral-500 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div class="flex items-center gap-2">
            <label :for="excludeId" class="w-20 text-xs text-neutral-400">Exclude:</label>
            <input
              :id="excludeId"
              v-model="excludePattern"
              @change="performSearch"
              type="text"
              placeholder="e.g., node_modules, *.test.js"
              class="flex-1 px-2 py-1 text-xs border rounded bg-neutral-900 border-neutral-700 text-neutral-100 placeholder-neutral-500 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>
      </div>

      <!-- Search Results Section -->
      <div class="flex-1 overflow-auto">
        <!-- Results summary -->
        <div
          v-if="searchResults.length > 0"
          class="flex items-center justify-center px-3 py-1.5 text-xs text-neutral-500 border-b border-neutral-800 shrink-0"
        >
          <span class="flex-1 text-center">{{ totalMatches }} results in {{ searchResults.length }} files</span>
          <button
            @click="collapseAll"
            class="p-0.5 rounded text-neutral-500 hover:text-neutral-300 hover:bg-neutral-700/50 transition-colors"
            title="Collapse All"
          >
            <ChevronsDownUp class="w-3.5 h-3.5" />
          </button>
        </div>
        <p
          v-if="search && !search.data.searchComplete"
          role="status"
          class="px-3 py-1.5 text-xs text-yellow-400 border-b border-neutral-800"
        >
          Too many matches to show them all. Narrow the search to find the rest.
        </p>

        <!-- Progress -->
        <div v-if="search?.data.searchProgress" class="p-4 text-sm text-neutral-400">
          <div class="mb-1">Searching... {{ search.data.searchProgress.filesSearched }} files</div>
          <div v-if="search.data.searchProgress.currentFile" class="text-xs truncate text-neutral-500">
            {{ search.data.searchProgress.currentFile }}
          </div>
        </div>

        <!-- Error -->
        <div v-else-if="search?.data.searchError" class="p-4">
          <div class="text-sm text-red-400">{{ search.data.searchError }}</div>
        </div>

        <!-- Results -->
        <div v-else-if="searchResults.length > 0" class="py-0.5">
          <div v-for="result in visibleResults" :key="result.path" class="mb-0.5">
            <!-- File header -->
            <button
              type="button"
              :aria-expanded="expandedResults.has(result.path)"
              @click="toggleResultExpanded(result.path)"
              class="flex items-center w-full text-left gap-1.5 px-3 py-[5px] hover:bg-neutral-800/60"
            >
              <ChevronRight
                :class="[
                  'w-3 h-3 shrink-0 text-neutral-500 transition-transform duration-150',
                  expandedResults.has(result.path) && 'rotate-90',
                ]"
              />
              <span class="text-[13px] truncate text-neutral-200 font-medium">{{ getFileName(result.path) }}</span>
              <span class="shrink-0 text-[11px] tabular-nums text-neutral-500 bg-neutral-700/40 px-1.5 py-0.5 rounded-full leading-none">{{
                placesIn(result)
              }}</span>
              <span class="text-xs truncate text-neutral-600 ml-auto">{{ getFileDirectory(result.path) }}</span>
            </button>

            <!-- Match lines -->
            <div v-if="expandedResults.has(result.path)" class="ml-5 mr-3 mb-1 border-l-2 border-neutral-700/60">
              <button
                v-for="(match, index) in result.matches"
                :key="`${result.path}-${index}`"
                type="button"
                @click="openMatch(result, match)"
                class="flex items-baseline w-full text-left gap-0 py-[3px] pl-2.5 pr-2 hover:bg-neutral-700/30 rounded-r-sm"
              >
                <span class="text-[11px] tabular-nums text-neutral-600 min-w-[3em] text-right shrink-0 select-none pr-3">{{
                  match.line
                }}</span>
                <span class="overflow-hidden font-mono text-[12px] text-neutral-400 whitespace-nowrap text-ellipsis">
                  <template v-for="(piece, at) in piecesOf(match)" :key="at">
                    <mark v-if="piece.found" class="text-yellow-200 bg-yellow-500/25 rounded-sm px-[2px]">{{ piece.text }}</mark>
                    <span v-else>{{ piece.text }}</span>
                  </template>
                </span>
              </button>
            </div>
          </div>

          <!-- Infinite scroll sentinel -->
          <div v-if="visibleFileCount < searchResults.length" ref="scrollSentinel" class="py-3 text-center text-[11px] text-neutral-600">
            Showing {{ visibleFileCount }} of {{ searchResults.length }} files
          </div>
        </div>

        <!-- No Results -->
        <EmptyState
          v-else-if="searchQuery && search?.at !== 'searching'"
          :icon="Search"
          title="No results found"
          subtitle="Try a different search term"
        />

        <!-- Initial State -->
        <EmptyState v-else :icon="Search" title="Search files" subtitle="Enter a search term to find in files" />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch, onMounted, onUnmounted, nextTick, useId } from 'vue';
import { useState } from '#generated/state-fe.ts';
import { ChevronRight, ChevronsDownUp, Search } from 'lucide-vue-next';
import CodePanelHeader from '#features/code/fe/features/CodePanelHeader.vue';
import NoDirectoryState from '#features/code/fe/features/NoDirectoryState.vue';
import EmptyState from '#features/code/fe/features/EmptyState.vue';
import type { SearchMatch, SearchResult } from '#features/code/be/types.ts';

// State selectors
const { state: code, send: sendCode, child } = useState('code');
const { state: search, send } = useState(() => child('search'));
// What is in the box, which is what the results under it are of also when the panel is shown again
const searchQuery = ref(search.value?.data.searchQuery ?? '');
const { send: sendExplorer } = useState(() => child('explorer'));
const searchResults = computed(() => search.value?.data.searchResults ?? []);
const baseDirectory = computed(() => code.value.data.baseDirectory);

const searchInput = ref<HTMLInputElement | null>(null);
const includeId = useId();
const excludeId = useId();

const focusInput = () =>
  nextTick(() => {
    searchInput.value?.focus();
    searchInput.value?.select();
  });
onMounted(focusInput);
// Cmd+Shift+F, pressed with this panel already shown
watch(() => code.value.data.searchFocusTrigger, focusInput);

// Local state
const FILE_PAGE_SIZE = 50;
const includePattern = ref(search.value?.data.searchOptions.includePattern ?? '');
const excludePattern = ref(search.value?.data.searchOptions.excludePattern ?? '');
const expandedResults = ref(new Set(searchResults.value.map((result) => result.path)));
const visibleFileCount = ref(FILE_PAGE_SIZE);
const scrollSentinel = ref<HTMLElement | null>(null);

const visibleResults = computed(() => searchResults.value.slice(0, visibleFileCount.value));

// Infinite scroll observer
let observer: IntersectionObserver | null = null;

const setupObserver = () => {
  observer?.disconnect();
  observer = new IntersectionObserver(
    (entries) => {
      if (entries[0]?.isIntersecting && visibleFileCount.value < searchResults.value.length) {
        visibleFileCount.value = Math.min(visibleFileCount.value + FILE_PAGE_SIZE, searchResults.value.length);
      }
    },
    { threshold: 0.1 },
  );
};

watch(scrollSentinel, (el) => {
  observer?.disconnect();
  if (el) {
    if (!observer) setupObserver();
    observer!.observe(el);
  }
});

onUnmounted(() => observer?.disconnect());

// Computed
const placesIn = (result: SearchResult): number => result.matches.reduce((sum, match) => sum + match.ranges.length, 0);
const totalMatches = computed(() => searchResults.value.reduce((sum, result) => sum + placesIn(result), 0));

/** A line's text in pieces, so that what was found in it is marked */
const piecesOf = ({ lineText, ranges }: SearchMatch) => {
  const pieces: { text: string; found: boolean }[] = [];
  let at = 0;
  for (const { start, end } of ranges) {
    pieces.push({ text: lineText.slice(at, start), found: false }, { text: lineText.slice(start, end), found: true });
    at = end;
  }
  pieces.push({ text: lineText.slice(at), found: false });
  return pieces.filter((piece) => piece.text);
};

const searchPlaceholder = computed(() => {
  return baseDirectory.value ? `Search in ${baseDirectory.value.split('/').pop()}` : 'Search in project';
});

// Methods
let searchTimeout: ReturnType<typeof setTimeout> | null = null;

/** The text last searched for from this box */
let searched = searchQuery.value;
// A search is also started from elsewhere, for the text selected in an editor: the box then says so
watch(
  () => search.value?.data.searchQuery ?? '',
  (query) => {
    if (query === searched) return;
    if (searchTimeout) clearTimeout(searchTimeout);
    searched = searchQuery.value = query;
  },
);

const performSearch = () => {
  if (searchTimeout) clearTimeout(searchTimeout);

  // Always sync current pattern values to state before searching
  updateOptions();

  if (!searchQuery.value) {
    searched = '';
    send({ type: 'search.CANCEL' });
    send({ type: 'search.CLEAR' });
    expandedResults.value.clear();
    visibleFileCount.value = FILE_PAGE_SIZE;
    return;
  }

  searchTimeout = setTimeout(() => {
    expandedResults.value.clear();
    visibleFileCount.value = FILE_PAGE_SIZE;
    searched = searchQuery.value;
    send({ type: 'search.START', query: searched });
  }, 300);
};

const toggleOption = (option: 'caseSensitive' | 'wholeWord' | 'useRegex') => {
  send({
    type: 'search.UPDATE_OPTIONS',
    options: {
      [option]: !(search.value?.data.searchOptions[option] ?? false),
    },
  });
  // Re-run search with updated option if there's an active query
  if (searchQuery.value) {
    nextTick(() => performSearch());
  }
};

const updateOptions = () => {
  send({
    type: 'search.UPDATE_OPTIONS',
    options: {
      includePattern: includePattern.value,
      excludePattern: excludePattern.value,
    },
  });
};

const collapseAll = () => {
  expandedResults.value.clear();
};

const toggleResultExpanded = (path: string) => {
  if (expandedResults.value.has(path)) {
    expandedResults.value.delete(path);
  } else {
    expandedResults.value.add(path);
  }
};

const openMatch = (result: SearchResult, match: SearchMatch) => {
  // Open file through explorer
  sendExplorer({
    type: 'explorer.OPEN_FILE',
    path: result.path,
  });

  // Tell the code surface to scroll to this line once the file is active
  sendCode({
    type: 'REVEAL_LINE',
    filePath: result.path,
    line: match.line,
    column: match.column,
    lineText: match.lineText,
  });
};

const getRelativePath = (path: string) => {
  if (baseDirectory.value && path.startsWith(baseDirectory.value)) {
    return path.slice(baseDirectory.value.length + 1);
  }
  return path;
};

const getFileName = (path: string) => {
  const rel = getRelativePath(path);
  return rel.split('/').pop() || rel;
};

const getFileDirectory = (path: string) => {
  const rel = getRelativePath(path);
  const parts = rel.split('/');
  if (parts.length <= 1) return '';
  return parts.slice(0, -1).join('/');
};

// Watch for option changes from state
watch(
  () => search.value?.data.searchOptions,
  (newOptions) => {
    if (!newOptions) return;
    includePattern.value = newOptions.includePattern;
    excludePattern.value = newOptions.excludePattern;
  },
);

// Auto-expand newly added results
watch(searchResults, (results, oldResults) => {
  const startIdx = oldResults?.length ?? 0;
  for (let i = startIdx; i < results.length; i++) {
    expandedResults.value.add(results[i].path);
  }
});
</script>
