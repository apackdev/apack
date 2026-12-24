<template>
  <!-- The row it stands in makes it as tall as itself. With a height of its own in percent, every row of the tree would be
     laid out again for each letter typed in the page beside it: 22 ms instead of 2 with 2,100 rows (23 December 2026) -->
  <nav class="flex min-w-0 flex-col bg-base" aria-label="Pages">
    <PageSearch ref="search" v-model="text" v-model:tag="tag" class="min-h-0 flex-1 p-2">
      <template #beside>
        <IconButton :icon="FilePlus2" label="New page" @click="pages.add({})" />
        <Menu :items="menu" align="end"><IconButton :icon="Ellipsis" label="More" /></Menu>
      </template>

      <div class="-mx-1 mt-2 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-1">
        <PanelSection v-if="favorites.length > 0" name="favorites" label="Favorites">
          <PageLinks :shown="favorites" :current="current" />
        </PanelSection>
        <PanelSection v-if="recent.length > 0" name="recent" label="Recent">
          <PageLinks :shown="recent" :current="current" />
        </PanelSection>
        <PanelSection name="tree" label="Pages" class="flex shrink-0 grow flex-col">
          <!-- All that is left under the heading is the tree's: its menu opens there too, and files can be dropped there -->
          <div class="grow"><PageTree /></div>
        </PanelSection>
        <PanelSection v-if="tags.length > 0" name="tags" label="Tags" :opens="false">
          <template #beside>
            <IconButton :icon="Settings2" label="Change the tags" size="sm" @click="isEditingTags = true" />
          </template>
          <ul>
            <li v-for="{ name, count } in tags" :key="name">
              <RowButton @click="tag = name">
                <template #icon>
                  <span class="h-2 w-2 shrink-0 rounded-full bg-fg-subtle" :style="{ background: colorOf(name) }" aria-hidden="true" />
                </template>
                {{ name }}
                <template #after>{{ count }}</template>
              </RowButton>
            </li>
          </ul>
        </PanelSection>
      </div>
    </PageSearch>

    <div class="shrink-0 border-t border-line px-2 py-1">
      <RowButton :icon="Trash2" :current="isTrash" @click="pages.place.go('trash')">
        Trash
        <template v-if="trashed > 0" #after>{{ trashed }}</template>
      </RowButton>
    </div>

    <Dialog
      v-model:open="isEditingTags"
      title="Tags"
      description="A tag that is renamed or removed here changes on every page that has it."
    >
      <TagList />
    </Dialog>
  </nav>
</template>

<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue';
import { Ellipsis, FilePlus2, Settings2, Trash2 } from 'lucide-vue-next';
import Dialog from '@apackdev/ui/design/Dialog';
import IconButton from '@apackdev/ui/design/IconButton';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';
import RowButton from '@apackdev/ui/design/RowButton';
import { allMenu, newItems } from './menus.ts';
import PageLinks from './PageLinks.vue';
import PageSearch from './PageSearch.vue';
import PageTree from './PageTree.vue';
import PanelSection from './PanelSection.vue';
import { usePages } from './pages.ts';
import TagList from './TagList.vue';

const pages = usePages();

const text = ref('');
const tag = ref<string>();

/** How many of the last pages are shown beside the tree */
const MOST_RECENT = 5;
const current = computed(() => pages.place.at('Document')?.id);
const favorites = computed(() => pages.all.value.filter(({ favorite }) => favorite));
const recent = computed(() => (pages.recent.data ?? []).slice(0, MOST_RECENT));

const tags = pages.tagsInUse;
const colorOf = (name: string) => pages.settings.tags.find((other) => other.name === name)?.color;
const isEditingTags = ref(false);

const trashed = computed(() => pages.inTrash.data?.length ?? 0);
const isTrash = computed(() => pages.place.at('trash') !== undefined);

const menu = (): MenuItem[] => [
  { heading: 'New' },
  ...newItems(pages),
  { separator: true },
  ...allMenu(pages),
  { label: 'Tags…', icon: Settings2, run: () => void (isEditingTags.value = true) },
];

const search = useTemplateRef<{ focus(): void }>('search');
defineExpose({ focusSearch: () => search.value?.focus() });
</script>
