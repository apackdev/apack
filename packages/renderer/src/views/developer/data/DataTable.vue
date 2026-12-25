<template>
  <ContextMenu :items="menuOf" label="Actions for this row" :disabled="!menu">
    <div class="overflow-auto">
      <!-- A grid to the keyboard: Tab reaches one row, the arrows go to the others, and Enter opens the one they are on -->
      <table
        ref="table"
        role="grid"
        tabindex="-1"
        :aria-label="label"
        class="min-w-full border-separate border-spacing-0 text-left text-sm outline-none"
        @click="openPressed"
        @keydown="onKey"
        @focusin="showFocused"
      >
        <thead>
          <tr>
            <th
              v-for="field in fields"
              :key="field"
              scope="col"
              class="sticky top-0 z-panel h-8 whitespace-nowrap border-b border-line bg-surface px-3 text-xs font-medium text-fg-muted"
              :aria-sort="sortable ? orderOf(field) : undefined"
            >
              <Button v-if="sortable" variant="ghost" size="sm" class="-mx-2" @click="emit('sort', nextSort(field))">
                {{ field }}
                <component :is="ARROWS[orderOf(field)]" :size="12" class="shrink-0" aria-hidden="true" />
              </Button>
              <template v-else>{{ field }}</template>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(row, index) in rows"
            :key="row.id ?? index"
            data-row
            :tabindex="index === tabStop ? 0 : -1"
            :aria-selected="index === selected"
            class="scroll-mt-8 cursor-default outline-none focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
            :class="index === selected ? 'bg-selected' : 'hover:bg-hover'"
          >
            <td v-for="(cell, column) in row.cells" :key="column" class="h-7 max-w-80 truncate border-b border-line px-3 text-fg">
              <CellText v-if="cell" :cell="cell" @follow="emit('follow', $event)" />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </ContextMenu>
</template>

<script setup lang="ts">
import { useTemplateRef } from 'vue';
import { ArrowDown, ArrowUp } from 'lucide-vue-next';
import type { Cell, RowsRequest } from '@apackdev/host/fe';
import Button from '@apackdev/ui/design/Button';
import ContextMenu from '@apackdev/ui/design/ContextMenu';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import { useRowKeys } from '../row-keys.ts';
import CellText from './CellText.vue';

type Sort = NonNullable<RowsRequest['sort']>;

const props = defineProps<{
  /** What it is a table of, for a screen reader */
  label: string;
  fields: readonly string[];
  rows: readonly { readonly id?: string; readonly cells: readonly (Cell | null)[] }[];
  /** Which row is shown beside it */
  selected?: number;
  /** A heading pressed asks for the rows in its order */
  sortable?: boolean;
  sort?: Sort;
  /** What a right click on a row offers */
  menu?: (row: number) => readonly MenuItem[];
}>();

const emit = defineEmits<{
  open: [row: number];
  /** The order asked for, or none, which is the newest first */
  sort: [sort: Sort | undefined];
  /** A row's id in a cell was pressed */
  follow: [id: string];
}>();

const ARROWS = { ascending: ArrowUp, descending: ArrowDown, none: undefined };

function orderOf(field: string): keyof typeof ARROWS {
  if (props.sort?.by !== field) return 'none';
  return props.sort.isDescending ? 'descending' : 'ascending';
}

function nextSort(field: string): Sort | undefined {
  const order = orderOf(field);
  if (order === 'none') return { by: field };
  return order === 'ascending' ? { by: field, isDescending: true } : undefined;
}

const table = useTemplateRef<HTMLTableElement>('table');
const { rowOf, tabStop, onFocus, move } = useRowKeys(table, () => props.rows.length);

/** Shows the whole of a heading that Tab goes to. The browser leaves one that is seen in part where it is */
function showFocused(event: FocusEvent) {
  onFocus(event);
  const focused = event.target as Element;
  // A press gives it the focus as well, and would end beside it if it moved
  if (focused.matches(':focus-visible')) focused.closest('th')?.scrollIntoView({ block: 'nearest' });
}

const menuOf = (clicked: Element) => {
  const row = rowOf(clicked);
  return row === undefined || !props.menu ? [] : props.menu(row);
};

function openPressed(event: MouseEvent) {
  const row = rowOf(event.target);
  // Text was marked, to be copied
  if (row !== undefined && window.getSelection()?.isCollapsed !== false) emit('open', row);
}

function onKey(event: KeyboardEvent) {
  if (move(event) || (event.key !== 'Enter' && event.key !== ' ')) return;
  const row = rowOf(event.target);
  if (row === undefined || event.target !== (event.target as Element).closest('[data-row]')) return;
  event.preventDefault();
  emit('open', row);
}
</script>
