<template>
  <!-- The address input keeps the focus and walks the options, so none of them is a tab stop -->
  <div
    :id="listId"
    role="listbox"
    aria-label="Suggestions"
    class="absolute left-0 right-0 top-full mt-0.5 bg-neutral-800 border border-neutral-700 rounded-lg shadow-lg z-50 overflow-hidden"
  >
    <button
      v-for="(suggestion, index) in suggestions"
      :id="`${listId}-${index}`"
      :key="suggestion.url"
      type="button"
      role="option"
      tabindex="-1"
      :aria-selected="index === selectedIndex"
      class="flex items-center w-full gap-3 px-3 py-2 text-left cursor-pointer text-sm transition-colors"
      :class="index === selectedIndex ? 'bg-neutral-700' : 'hover:bg-neutral-700/50'"
      @mousedown.prevent
      @click="$emit('select', index)"
      @mouseenter="$emit('hover', index)"
    >
      <img
        v-if="suggestion.favicon && !failedFavicons.has(suggestion.url)"
        :src="suggestion.favicon"
        alt=""
        class="w-4 h-4 flex-shrink-0"
        @error="failedFavicons.add(suggestion.url)"
      />
      <span v-else class="w-4 h-4 flex-shrink-0 rounded bg-neutral-600" />

      <span class="flex-1 min-w-0">
        <span class="block text-neutral-200 truncate text-xs">{{ suggestion.title || formatUrl(suggestion.url) }}</span>
        <span v-if="suggestion.title" class="block text-neutral-500 text-xs truncate">{{ formatUrl(suggestion.url) }}</span>
      </span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { reactive } from 'vue';
import type { AutocompleteSuggestion } from '../state.ts';
import { displayUrl as formatUrl } from '../history.ts';

const failedFavicons = reactive(new Set<string>());

defineProps<{
  /** The list's id, which the input names as what it controls; an option's is this with its index after it */
  listId: string;
  suggestions: readonly AutocompleteSuggestion[];
  selectedIndex: number;
}>();

defineEmits<{
  select: [index: number];
  hover: [index: number];
}>();
</script>
