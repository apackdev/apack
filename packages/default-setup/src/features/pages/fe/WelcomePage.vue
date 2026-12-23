<template>
  <div class="h-full overflow-y-auto">
    <EmptyState
      v-if="pages.isRead.value && pages.all.value.length === 0"
      title="No pages yet"
      text="Write one, bring in a folder of Markdown files, or show a folder on disk among your pages."
      :icon="NotebookText"
    >
      <Button variant="solid" tone="accent" :icon="Plus" @click="pages.add({})">New page</Button>
      <Button :icon="Upload" @click="pages.importPages()">Import…</Button>
      <Button :icon="HardDrive" @click="pages.linkFolder()">Folder on disk…</Button>
    </EmptyState>
    <div v-else-if="pages.isRead.value" class="mx-auto flex min-h-full w-full max-w-2xl flex-col px-6 pb-10 pt-12">
      <h1 class="pb-5 text-center text-xl font-semibold text-fg">{{ greeting }}</h1>
      <PageSearch ref="search" v-model="text" class="min-h-0">
        <template #beside><Button variant="solid" tone="accent" :icon="Plus" @click="pages.add({})">New page</Button></template>
        <div class="flex flex-col gap-6 pt-6">
          <section v-for="{ name, shown } in lists" :key="name">
            <h2 class="px-2 pb-1 text-xs font-medium text-fg-subtle">{{ name }}</h2>
            <PageLinks :shown="shown" wide />
          </section>
        </div>
      </PageSearch>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue';
import { HardDrive, NotebookText, Plus, Upload } from 'lucide-vue-next';
import { usePageCommands } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import PageLinks from './PageLinks.vue';
import PageSearch from './PageSearch.vue';
import { usePages } from './pages.ts';

const pages = usePages();
const text = ref('');
const search = useTemplateRef<{ focus(): void }>('search');
usePageCommands({ find: () => search.value?.focus() });
const lists = computed(() =>
  [
    { name: 'Recently open', shown: pages.recent.data ?? [] },
    { name: 'Favorites', shown: pages.all.value.filter(({ favorite }) => favorite) },
  ].filter(({ shown }) => shown.length > 0),
);

const hour = new Date().getHours();
const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
</script>
