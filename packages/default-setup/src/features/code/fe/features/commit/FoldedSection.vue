<template>
  <PanelResizer v-if="shown && isOpen" orientation="vertical" subtle :label="`Resize ${label.toLowerCase()}`" @resize="resize" />
  <ContextMenu v-if="shown" :items="sections" label="Sections">
    <section class="shrink-0 border-t border-line px-1.5 py-1" :aria-label="label">
      <Disclosure v-model:open="isOpen" :label="label" heading :busy="busy">
        <template #about>
          <span class="tabular-nums">{{ found === undefined ? count : `${found}/${count}` }}</span>
        </template>
        <template #beside>
          <IconButton
            v-if="searchLabel"
            ref="searchToggle"
            :icon="Search"
            :label="searchLabel"
            size="sm"
            :pressed="isSearching"
            @click="toggleSearch"
          />
          <slot name="beside" />
        </template>
        <SearchBox
          v-if="searchLabel && isSearching"
          ref="searchBox"
          v-model="query"
          :label="searchLabel"
          size="sm"
          class="mb-1"
          @keydown.esc="endByKey"
        />
        <div class="overflow-y-auto" :style="{ maxHeight: `${height}px` }"><slot /></div>
      </Disclosure>
    </section>
  </ContextMenu>
</template>

<script setup lang="ts">
import { nextTick, ref, useTemplateRef, watch } from 'vue';
import { Search } from 'lucide-vue-next';
import ContextMenu from '@apackdev/ui/design/ContextMenu';
import Disclosure from '@apackdev/ui/design/Disclosure';
import IconButton from '@apackdev/ui/design/IconButton';
import SearchBox from '@apackdev/ui/design/SearchBox';
import PanelResizer from '@apackdev/ui/layout/panel-resizer';
import { useSectionsMenu } from '../../composables/useSectionsMenu.ts';

/** A part of the panel under the changes: folded until it is opened, and then as high as it was made */
defineProps<{
  label: string;
  /** Whether there is anything to show. That it was opened, and how high it was made, stays for when there is again */
  shown: boolean;
  /** How much it holds */
  count: number;
  /** How much of that a search found, while there is one */
  found?: number;
  busy?: boolean;
  /** What searching it is called. Without it, it can't be searched */
  searchLabel?: string;
}>();
/** What is searched for in it: nothing where it is not searched */
const query = defineModel<string>('query', { default: '' });
const isOpen = defineModel<boolean>('open', { default: false });
defineSlots<{
  default(): unknown;
  /** Its own buttons, at the end of its heading */
  beside?(): unknown;
}>();

const sections = useSectionsMenu();

const MIN_HEIGHT = 80;
const MAX_HEIGHT = 400;
const height = ref(192);
/** Its upper edge is moved, so a way down makes it lower */
const resize = (delta: number) => {
  height.value = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, height.value - delta));
};

const isSearching = ref(false);
const searchBox = useTemplateRef('searchBox');
const searchToggle = useTemplateRef<{ $el: HTMLElement }>('searchToggle');

async function toggleSearch() {
  if (isSearching.value) return endSearch();
  isOpen.value = true;
  isSearching.value = true;
  await nextTick();
  searchBox.value?.focus();
}

function endSearch() {
  isSearching.value = false;
  query.value = '';
}

/** Escape puts an empty box away. One with something in it empties itself first */
function endByKey(event: KeyboardEvent) {
  if (event.isComposing || query.value) return;
  event.preventDefault();
  endSearch();
  searchToggle.value?.$el.focus();
}

watch(isOpen, (open) => {
  if (!open) endSearch();
});
</script>
