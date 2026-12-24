<template>
  <div class="flex min-h-0 flex-col">
    <div class="flex shrink-0 items-center gap-1">
      <SearchBox
        ref="box"
        v-model="text"
        label="Search pages"
        class="min-w-0 flex-1"
        :loading="isSearching && !isAnswered && search.error === undefined"
        :aria-controls="isSearching ? listId : undefined"
        :aria-activedescendant="active ? idOf(active) : undefined"
        @keydown="onKey"
      >
        <template v-if="tag !== undefined" #after>
          <Badge class="mr-1" :color="colorOf(tag)" :remove-label="`Search all, not only ${tag}`" @remove="tag = undefined">{{
            tag
          }}</Badge>
        </template>
      </SearchBox>
      <slot name="beside" />
    </div>
    <div v-if="isSearching" class="min-h-0 flex-1 overflow-y-auto pt-1">
      <ul v-if="found.length > 0" :id="listId" role="listbox" aria-label="Pages found">
        <!-- The keys are the search box's, which says which of these is chosen -->
        <!-- eslint-disable-next-line vuejs-accessibility/click-events-have-key-events -->
        <li
          v-for="page in found"
          :id="idOf(page.id)"
          :key="page.id"
          role="option"
          tabindex="-1"
          :aria-selected="page.id === active"
          class="cursor-default rounded px-2 py-1.5"
          :class="page.id === active ? 'bg-selected' : 'hover:bg-hover'"
          @mousedown.prevent
          @click="open(page.id)"
        >
          <div class="flex items-center gap-1.5 text-sm text-fg">
            <PageIcon :page="page" />
            <Highlight :text="titleOf(page)" :ranges="page.title.trim() ? page.titleMarks : []" class="min-w-0 flex-1 truncate" />
          </div>
          <Highlight v-if="page.text" :text="page.text" :ranges="page.textMarks" class="ml-5 mt-0.5 line-clamp-2 text-xs text-fg-muted" />
        </li>
      </ul>
      <Banner v-else-if="search.error !== undefined" tone="danger" inset>Couldn’t search: {{ search.error }}</Banner>
      <p v-else-if="isAnswered" class="px-2 py-6 text-center text-sm text-fg-muted">
        {{ text.trim() ? `Nothing matches “${text.trim()}”` : `No page is tagged “${tag}”` }}
      </p>
    </div>
    <slot v-else />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, useId, useTemplateRef, watch } from 'vue';
import Badge from '@apackdev/ui/design/Badge';
import Banner from '@apackdev/ui/design/Banner';
import Highlight from '@apackdev/ui/design/Highlight';
import SearchBox from '@apackdev/ui/design/SearchBox';
import { useDebounce } from '@apackdev/ui/composables/useDebounce';
import type { PageId } from '../entities.ts';
import { titleOf } from '../tree.ts';
import PageIcon from './PageIcon.vue';
import { usePages } from './pages.ts';

const text = defineModel<string>({ default: '' });
/** Only pages that have this tag */
const tag = defineModel<string>('tag');

const { view, settings, open } = usePages();
const isSearching = computed(() => text.value.trim() !== '' || tag.value !== undefined);

/** The text that is searched for: what was typed, once it has rested a moment */
const settled = ref(text.value);
const { debounced: settle } = useDebounce((typed: string) => {
  settled.value = typed;
}, 50);
watch(text, (typed) => {
  if (typed.trim()) settle(typed);
  else settled.value = '';
});
const search = view.search(() => (settled.value.trim() !== '' || tag.value !== undefined) && { text: settled.value, tag: tag.value }, {
  keepPrevious: true,
});
const isAnswered = computed(() => search.status === 'ready' && settled.value.trim() === text.value.trim());
const found = computed(() => (isSearching.value ? (search.data ?? []) : []));

const active = ref<PageId>();
watch(found, (pages) => {
  if (!pages.some(({ id }) => id === active.value)) active.value = pages[0]?.id;
});
const listId = useId();
const idOf = (id: PageId) => `${listId}-${id}`;
const colorOf = (name: string) => settings.tags.find((other) => other.name === name)?.color;

function onKey(event: KeyboardEvent) {
  if (event.isComposing || found.value.length === 0) return;
  const at = found.value.findIndex(({ id }) => id === active.value);
  if (event.key === 'ArrowDown') goTo(Math.min(at + 1, found.value.length - 1));
  else if (event.key === 'ArrowUp') goTo(Math.max(at - 1, 0));
  else if (event.key === 'Enter' && active.value) open(active.value);
  else return;
  event.preventDefault();
}

function goTo(at: number) {
  active.value = found.value[at].id;
  document.getElementById(idOf(active.value))?.scrollIntoView({ block: 'nearest' });
}

const box = useTemplateRef<{ focus(): void; select(): void }>('box');
defineExpose({
  focus() {
    box.value?.focus();
    box.value?.select();
  },
});
</script>
