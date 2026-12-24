<template>
  <div class="flex max-w-3xl flex-col gap-6">
    <p role="status" class="sr-only">{{ formatCount(found.length, 'page') }}</p>
    <section v-for="{ page, settings } in found" :key="page.id" :aria-labelledby="`${id}-${page.id}`" class="min-w-0">
      <h2 :id="`${id}-${page.id}`" class="flex min-w-0 items-center gap-2 text-lg font-semibold">
        <component :is="page.icon" :size="16" class="shrink-0 text-fg-subtle" aria-hidden="true" />
        <Button variant="link" @click="emit('open', page.id)"><Highlight :text="page.title" :query="query" /></Button>
        <span v-if="page.detail" class="truncate text-xs font-normal text-fg-subtle">{{ page.detail }}</span>
      </h2>
      <SettingsForm v-if="settings.length > 0 && page.settings" class="mt-2" v-bind="page.settings" :query="query" />
      <component :is="page.finds.form" v-else-if="settings.length > 0 && page.finds" class="mt-2" :query="query" />
      <p v-else-if="page.description" class="mt-1 text-sm text-fg-muted"><Highlight :text="page.description" :query="query" /></p>
    </section>
    <EmptyState
      v-if="found.length === 0"
      :icon="SearchX"
      :title="`Nothing matches “${query.trim()}”`"
      text="Try fewer or different words."
    />
  </div>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';
import { SearchX } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import Highlight from '@apackdev/ui/design/Highlight';
import { formatCount } from '@apackdev/ui/format';
import { useWindowSettingsSnapshot } from '@/runtime/settings';
import type { SettingsPageEntry } from './page-list.ts';
import { foundPages } from './search.ts';
import SettingsForm from './SettingsForm.vue';

/** What is found in all of the settings: those that are, to be changed right here, each under the page it is on */
const props = defineProps<{ query: string; pages: readonly SettingsPageEntry[] }>();
const emit = defineEmits<{ open: [page: string] }>();

const id = useId();
const snapshot = useWindowSettingsSnapshot();

const found = computed(() => foundPages(props.query, props.pages, snapshot.value?.catalog));
</script>
