<template>
  <div class="flex max-w-3xl flex-col gap-6">
    <p role="status" class="sr-only">{{ formatCount(found.length, 'page') }}</p>
    <section v-for="{ page, hasSettings } in found" :key="page.id" :aria-labelledby="`${id}-${page.id}`" class="min-w-0">
      <h2 :id="`${id}-${page.id}`" class="flex min-w-0 items-center gap-2 text-lg font-semibold">
        <component :is="page.icon" :size="16" class="shrink-0 text-fg-subtle" aria-hidden="true" />
        <Button variant="link" @click="emit('open', page.id)"><Highlight :text="page.title" :query="query" /></Button>
      </h2>
      <SettingsForm v-if="hasSettings" class="mt-2" v-bind="page.settings!" :query="query" />
      <p v-else-if="page.description" class="mt-1 text-sm text-fg-muted"><Highlight :text="page.description" :query="query" /></p>
    </section>
    <EmptyState
      v-if="found.length === 0"
      :icon="SearchX"
      :title="`Nothing is called “${query.trim()}”`"
      text="Try fewer words, or other ones."
    />
  </div>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';
import { SearchX } from 'lucide-vue-next';
import { isFoundInForm } from '@apackdev/ui/components/SchemaForm';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import Highlight from '@apackdev/ui/design/Highlight';
import { formatCount } from '@apackdev/ui/format';
import { useWindowSettingsSnapshot } from '@/runtime/settings';
import { declarationOf } from './forms';
import type { SettingsPageEntry } from './page-list';
import SettingsForm from './SettingsForm.vue';

/** What is found in all of the settings: those that are, to be changed right here, each under the page it is on */
const props = defineProps<{ query: string; pages: readonly SettingsPageEntry[] }>();
const emit = defineEmits<{ open: [page: string] }>();

const id = useId();
const snapshot = useWindowSettingsSnapshot();

const found = computed(() => {
  const words = props.query.toLowerCase().split(/\s+/).filter(Boolean);
  return props.pages.flatMap((page) => {
    const declaration = page.settings && declarationOf(snapshot.value?.catalog, page.settings);
    const hasSettings = !!declaration && isFoundInForm(props.query, declaration.schema, declaration.layout);
    const text = [page.title, page.description, page.detail, page.words].join(' ').toLowerCase();
    return hasSettings || words.every((word) => text.includes(word)) ? [{ page, hasSettings }] : [];
  });
});
</script>
