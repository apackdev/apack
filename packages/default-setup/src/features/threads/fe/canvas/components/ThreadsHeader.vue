<template>
  <header class="@container flex h-header shrink-0 items-center gap-2 border-b border-line px-3">
    <Segmented v-model="view" label="View" hide-label size="sm" :options="VIEWS" />
    <template v-if="view !== 'dashboard'">
      <Menu :items="filters" align="start">
        <Button variant="ghost" size="sm" :icon="Filter">Filter</Button>
      </Menu>
      <Button v-if="chosen > 0" variant="ghost" size="sm" @click="clear">
        Clear filters <span class="tabular-nums text-fg-subtle">({{ chosen }})</span>
      </Button>
      <Badge v-if="filter.archived" :icon="Archive" remove-label="Hide archived threads" @remove="showArchive(false)">
        Archived threads
      </Badge>
    </template>
    <span class="flex-1" />
    <SearchBox v-if="view !== 'dashboard'" v-model="text" label="Search threads" size="sm" class="min-w-0 max-w-56 flex-1" />
    <Button variant="solid" tone="accent" size="sm" :icon="Plus" @click="send({ type: 'SHOW_CREATE_FORM' })">New thread</Button>
  </header>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Archive, Columns3, Filter, List, PanelLeft, Plus } from 'lucide-vue-next';
import { useDebouncedSave } from '@apackdev/ui/composables/useDebounce';
import Badge from '@apackdev/ui/design/Badge';
import Button from '@apackdev/ui/design/Button';
import { dotOf } from '@apackdev/ui/design/dot-of';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';
import SearchBox from '@apackdev/ui/design/SearchBox';
import Segmented from '@apackdev/ui/design/Segmented';
import { useFeature, useSettings, useState } from '#generated/fe.ts';
import { useListFilter } from '../../composables/useListFilter.ts';

/** Over the list, the board and the dashboard: which of the three it is, and what the first two leave out */
const { state: threads, send } = useState('threads');
const { filter, change, clear } = useListFilter();
const { value: settings } = useSettings('threads');
const tagsInUse = useFeature('threads').view.tags();

const VIEWS = [
  { value: 'list', label: 'List', icon: List },
  { value: 'kanban', label: 'Board', icon: Columns3 },
  { value: 'dashboard', label: 'Artifacts', icon: PanelLeft },
] as const;
const SHOW = { list: 'VIEW_LIST', kanban: 'VIEW_KANBAN', dashboard: 'VIEW_DASHBOARD' } as const;
const view = computed({
  get: () => VIEWS.find(({ value }) => value === threads.value.at)?.value,
  set: (value) => value && send({ type: SHOW[value] }),
});

const text = ref(filter.value.text);
// Each of the three has a header of its own, so what was typed as another is opened is still to be looked for there
const { debounced: search } = useDebouncedSave(() => change({ text: text.value }), 200);
watch(text, search);
watch(
  () => filter.value.text,
  (now) => {
    if (now === '') text.value = '';
  },
);

const chosen = computed(() => filter.value.statuses.length + filter.value.tags.length + filter.value.states.length);

/** The tags of the settings, then those that only threads have */
const tags = computed(() => {
  const known = settings.value?.tags ?? [];
  const others = (tagsInUse.data ?? []).filter((name) => known.every((tag) => tag.name !== name));
  return [...known, ...others.map((name) => ({ name, color: undefined }))];
});

function filters(): MenuItem[] {
  const { statuses = [], chatStates = [] } = settings.value ?? {};
  const { isRoot, archived } = filter.value;
  return [
    ...choices(
      'Status',
      'statuses',
      statuses.map(({ label, color }) => ({ value: label, label, color })),
    ),
    ...choices(
      'Activity',
      'states',
      chatStates.map(({ id, label, color }) => ({ value: id, label, color })),
    ),
    ...choices(
      'Tags',
      'tags',
      tags.value.map(({ name, color }) => ({ value: name, label: name, color })),
    ),
    { separator: true },
    // On the board a thread stands under its status, whatever else it stands under
    ...(view.value === 'list'
      ? [{ label: 'Hide child threads', checked: isRoot, staysOpen: true, run: () => change({ isRoot: !isRoot }) }]
      : []),
    { label: 'Archived threads', checked: archived, run: () => showArchive(!archived) },
  ];
}

/** Each of these to choose or not, one after another */
function choices(
  heading: string,
  key: 'statuses' | 'states' | 'tags',
  options: readonly { value: string; label: string; color: string | undefined }[],
): MenuItem[] {
  if (options.length === 0) return [];
  const now = filter.value[key];
  return [
    { heading },
    ...options.map(({ value, label, color }) => {
      const isOn = now.includes(value);
      const run = () => change({ [key]: isOn ? now.filter((other) => other !== value) : [...now, value] });
      return { label, icon: dotOf(color), checked: isOn, staysOpen: true, run };
    }),
  ];
}

/** Goes to the list as well, wherever it was asked for */
function showArchive(archived: boolean) {
  change({ archived });
  send({ type: 'VIEW_LIST' });
}
</script>
