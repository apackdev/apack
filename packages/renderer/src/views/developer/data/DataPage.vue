<template>
  <div class="flex min-h-0">
    <template v-if="catalog.data">
      <div class="shrink-0 border-r border-line" :style="{ width: `${width}px` }">
        <CatalogList :catalog="catalog.data" :type="rows?.type" @choose="choose" />
      </div>
      <PanelResizer orientation="horizontal" subtle label="Resize the list" @resize="width += $event" />
      <div class="min-w-0 flex-1">
        <ConsoleView
          v-if="kind"
          :key="kind"
          :kind="kind"
          :catalog="catalog.data"
          :saved="savedQueries.data ?? []"
          :is-type="isType"
          @follow="openRow"
        />
        <RowsView v-else-if="rows" :key="rows.type" :place="rows" :is-type="isType" @go="go" />
        <EmptyState v-else class="h-full" :icon="Table2" title="Choose a type to see its rows" />
      </div>
    </template>
    <EmptyState v-else-if="catalog.error" class="flex-1" title="Couldn't read the database" :text="catalog.error" />
    <div v-else class="flex flex-1 items-center justify-center text-fg-subtle"><Spinner size="lg" label="Loading the database" /></div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Table2 } from 'lucide-vue-next';
import { codeFor, HOST, type CatalogItem, type DeveloperFeature } from '@apackdev/host/fe';
import { confirm, useFeature, usePlace } from '@apackdev/sdk/fe';
import EmptyState from '@apackdev/ui/design/EmptyState';
import Spinner from '@apackdev/ui/design/Spinner';
import PanelResizer from '@apackdev/ui/layout/panel-resizer';
import { usePanelSize } from '../panel-size.ts';
import type { DeveloperPlaces, RowsPlace } from '../places.ts';
import CatalogList from './CatalogList.vue';
import { useConsoleCode, type CodeKind } from './console.ts';
import ConsoleView from './ConsoleView.vue';
import RowsView from './RowsView.vue';

const { view } = useFeature<DeveloperFeature>(HOST.developer);
const catalog = view.catalog();
const savedQueries = view.savedQueries();
const isType = (name: string) => catalog.data?.types.some((type) => type.name === name) ?? false;

const place = usePlace<DeveloperPlaces>();
const rows = computed(() => place.at('rows'));
/** Which of the two consoles is open, if one is */
const kind = computed((): CodeKind | undefined => (['query', 'transaction'] as const).find((name) => place.at(name)));

/** The same rows with `changes`: another page of them, another order, another row beside them */
function go(changes: Partial<RowsPlace>, options?: { replace: boolean }) {
  // Whatever became nothing is left out, so that the same rows are the same place
  const kept = Object.entries({ ...rows.value, ...changes }).filter(([, value]) => value !== undefined);
  place.go('rows', Object.fromEntries(kept) as unknown as RowsPlace, options);
}

const openRow = (id: string) => place.go('rows', { type: id.slice(0, id.indexOf('-')), id });

const consoles = { query: useConsoleCode('query'), transaction: useConsoleCode('transaction') };

/** A type is shown as its rows. For anything else, and in a console, there is code that shows it */
async function choose(item: CatalogItem) {
  if (!kind.value && item.kind === 'type') return place.go('rows', { type: item.name });
  // An editor that is open takes back what is put in it. One that isn't has nothing to undo
  if (!kind.value && consoles.query.isOwn()) {
    const isSure = await confirm({
      title: 'Replace your query?',
      text: `The code you wrote is replaced with a query for ${item.name}. This can't be undone.`,
      action: 'Replace',
    });
    if (!isSure) return;
  }
  const shown = kind.value ?? 'query';
  consoles[shown].put(codeFor(item));
  place.go(shown);
}

const width = usePanelSize('catalog', { initial: 240, min: 160, max: 480 });
</script>
