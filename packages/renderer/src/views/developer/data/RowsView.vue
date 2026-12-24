<template>
  <div class="flex h-full min-w-0">
    <div class="flex min-w-0 flex-1 flex-col">
      <!-- Beside an open row there may be no room for all of it, and then the pages come under the rest -->
      <div class="flex min-h-9 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-3 py-1">
        <SearchBox
          v-model="filter"
          :label="`Search ${place.type} rows`"
          placeholder="Search rows: word, -exclude, field:word"
          size="sm"
          class="min-w-32 max-w-96 flex-1"
          :loading="rows.status === 'loading'"
        />
        <Checkbox
          class="shrink-0"
          label="In the trash"
          :model-value="place.isInTrash ?? false"
          @update:model-value="emit('go', { isInTrash: $event || undefined, from: undefined })"
        />
        <Pager
          v-if="rows.data"
          class="ml-auto"
          :from="place.from ?? 0"
          :size="PAGE"
          :total="rows.data.total"
          @go="emit('go', { from: $event || undefined })"
        />
      </div>

      <LoadState v-if="rows.data === undefined || rows.error !== undefined" class="flex-1" :of="rows" what="the rows" />
      <DataTable
        v-else-if="rows.data?.rows.length"
        class="min-h-0 flex-1"
        :label="`${place.type} rows`"
        :fields="rows.data.fields"
        :rows="rows.data.rows"
        :selected="rows.data.rows.findIndex(({ id }) => id === place.id)"
        sortable
        :sort="place.sort"
        :menu="(index) => menuOf(rows.data!.rows[index]!.id)"
        @open="emit('go', { id: rows.data.rows[$event]!.id })"
        @follow="emit('go', { id: $event })"
        @sort="emit('go', { sort: $event, from: undefined })"
      />
      <EmptyState v-else-if="nothing" class="flex-1" v-bind="nothing" />
      <p v-if="rows.data?.searched !== undefined" class="border-t border-line px-3 py-1.5 text-xs text-fg-subtle">
        Only the first {{ formatCount(rows.data.searched) }} rows were searched. To search all of them, use a query.
      </p>
    </div>

    <template v-if="place.id !== undefined">
      <PanelResizer orientation="horizontal" subtle label="Resize the row's details" @resize="width -= $event" />
      <div class="shrink-0 border-l border-line" :style="{ width: `${width}px` }">
        <RowDetails
          :id="place.id"
          :view="row"
          :is-type="isType"
          @follow="emit('go', { id: $event })"
          @copy-json="copyJson(place.id)"
          @copy-id="copyId(place.id)"
          @delete="remove(place.id)"
          @close="emit('go', { id: undefined })"
        />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { HOST, type DeveloperFeature } from '@apackdev/host/fe';
import { useFeature } from '@apackdev/sdk/fe';
import { useDebounce } from '@apackdev/ui/composables/useDebounce';
import Checkbox from '@apackdev/ui/design/Checkbox';
import EmptyState from '@apackdev/ui/design/EmptyState';
import LoadState from '@apackdev/ui/design/LoadState';
import SearchBox from '@apackdev/ui/design/SearchBox';
import { formatCount } from '@apackdev/ui/format';
import PanelResizer from '@apackdev/ui/design/PanelResizer';
import { usePanelSize } from '../panel-size.ts';
import { PAGE, type RowsPlace } from '../places.ts';
import DataTable from './DataTable.vue';
import Pager from './Pager.vue';
import { useRowActions } from './row-actions.ts';
import RowDetails from './RowDetails.vue';

/** The rows of one type. Another type is another of these */
const props = defineProps<{ place: RowsPlace; isType: (name: string) => boolean }>();

const emit = defineEmits<{
  /** Other rows of the type, or another row beside them. `replace` takes the place of where the page is, for going back */
  go: [changes: Partial<RowsPlace>, options?: { replace: boolean }];
}>();

const { view } = useFeature<DeveloperFeature>(HOST.developer);
const rows = view.rows(
  () => {
    const { type, sort, filter, isInTrash, from = 0 } = props.place;
    return { type, sort, filter, isInTrash, from, count: PAGE };
  },
  { keepPrevious: true },
);
const row = view.row(() => (props.place.id === undefined ? undefined : { id: props.place.id }));

const { copyJson, copyId, remove, menuOf } = useRowActions((id) => {
  if (id === props.place.id) emit('go', { id: undefined }, { replace: true });
});

const filter = ref(props.place.filter ?? '');
const { debounced: find } = useDebounce(
  (text: string) => emit('go', { filter: text.trim() ? text : undefined, from: undefined }, { replace: true }),
  200,
);
watch(filter, (text) => {
  if (text !== (props.place.filter ?? '')) find(text);
});
// Back and forward change what is asked for as well
watch(
  () => props.place.filter ?? '',
  (asked) => {
    if (asked.trim() !== filter.value.trim()) filter.value = asked;
  },
);

// The last page may go with its rows
watch(
  () => rows.data,
  (now) => {
    if (!now || now.rows.length > 0 || now.total === 0) return;
    emit('go', { from: Math.floor((now.total - 1) / PAGE) * PAGE || undefined }, { replace: true });
  },
);

const nothing = computed(() => {
  const { type, filter: asked, isInTrash } = props.place;
  if (rows.data === undefined || (rows.data && rows.data.total > 0)) return undefined;
  if (rows.data === null) return { title: `No type named ${type}`, text: 'The pack that declares it may be turned off or removed.' };
  if (asked)
    return {
      title: `Nothing matches “${asked.trim()}”`,
      text: 'Every word has to be somewhere in the row. To search one field, type field:word.',
    };
  return { title: isInTrash ? 'No rows in the trash' : 'No rows yet' };
});

const width = usePanelSize('row-details', { initial: 360, min: 240, max: 720 });
</script>
