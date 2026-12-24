<template>
  <div role="group" :aria-label="field.label" class="flex min-w-0 flex-col gap-1.5">
    <div v-if="isCaptioned" aria-hidden="true" class="grid gap-2 text-xs text-fg-subtle" :style="columns">
      <span v-if="isOrdered" />
      <span v-for="cell in lines.cells" :key="cell.name" class="truncate">{{ cell.kind === 'color' ? '' : cell.label }}</span>
    </div>
    <ReorderList v-show="drawn.length > 0" ref="list" :items="drawn" :name-of="nameOf" class="gap-1.5" @reorder="set($event, 'chosen')">
      <template #default="{ item: line, index, handle }">
        <div role="group" :aria-label="nameOf(line, index)" class="grid items-start gap-2" :style="columns">
          <ReorderHandle v-if="isOrdered" v-bind="handle" class="h-7" />
          <SchemaControl
            v-for="cell in lines.cells"
            :key="cell.name"
            :class="cell.kind === 'switch' && 'mt-[5px]'"
            :field="cell"
            :shown="shownFor(cell, line.row[cell.name])"
            :error="problems.find((problem) => problem.row === index && problem.cell === cell.name)?.message"
            is-named-inside
            @change="(shown, kind) => write(line, cell, shown, kind)"
          />
          <IconButton
            data-remove
            :icon="X"
            :label="`Remove ${nameOf(line, index)}`"
            :disabled="drawn.length <= lines.min"
            @click="remove(index)"
          />
        </div>
      </template>
    </ReorderList>
    <!-- It only listens to Enter in its fields -->
    <div v-if="drawn.length < lines.max" ref="adding" role="presentation" @keydown.enter="onEnter">
      <div role="group" :aria-label="`Add to ${field.label}`" class="grid items-start gap-2" :style="columns">
        <span v-if="isOrdered" />
        <SchemaControl
          v-for="cell in lines.cells"
          :key="cell.name"
          :class="cell.kind === 'switch' && 'mt-[5px]'"
          :field="cell"
          :shown="shownFor(cell, fresh[cell.name])"
          :error="isTold ? problemsInFresh.find((problem) => problem.cell === cell.name)?.message : undefined"
          is-named-inside
          @change="(shown) => writeFresh(cell, shown)"
        />
        <IconButton
          :icon="Plus"
          :label="`Add to ${field.label}`"
          :tone="isWritten ? 'accent' : 'neutral'"
          :disabled="!isWritten"
          @click="add"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, shallowRef, useTemplateRef, watch } from 'vue';
import { Plus, X } from 'lucide-vue-next';
import IconButton from '../../design/IconButton.vue';
import ReorderHandle from '../../design/ReorderHandle.vue';
import ReorderList from '../../design/ReorderList.vue';
import {
  newRow,
  problemsWith,
  shownFor,
  valueFor,
  withValue,
  type ControlField,
  type FieldProblem,
  type LinesField,
} from './schema-fields.ts';
import SchemaControl from './SchemaControl.vue';
import type { ChangeKind } from './use-field-draft.ts';

type Row = Record<string, unknown>;
/** A line, which stays the one it is whatever is written in it */
type Line = { row: Row };

const props = defineProps<{ field: LinesField; shown: readonly Row[]; problems: readonly FieldProblem[] }>();
const emit = defineEmits<{ change: [rows: Row[], kind: ChangeKind] }>();

const lines = computed(() => (props.field.kind === 'record' ? props.field.rows : props.field));
// The names in an object have no order
const isOrdered = computed(() => props.field.kind === 'rows' && props.field.max > 1);

/** A line of a color and a name says itself what it is. Of more, each has its name above */
const isCaptioned = computed(() => lines.value.cells.filter(({ kind }) => kind !== 'color').length > 1);

const WIDTHS: Partial<Record<ControlField['kind'], string>> = {
  color: '28px',
  number: '96px',
  choice: 'minmax(96px, 0.6fr)',
};
/** A switch is narrower than the names of most, and its column has to hold its name: 7 pixels a letter are room enough for any */
const widthOf = ({ kind, label }: ControlField) =>
  kind === 'switch' ? `${Math.max(48, 7 * label.length)}px` : (WIDTHS[kind] ?? 'minmax(0, 1fr)');
const columns = computed(() => {
  const cells = lines.value.cells.map(widthOf);
  return { gridTemplateColumns: [...(isOrdered.value ? ['14px'] : []), ...cells, '28px'].join(' ') };
});

const drawn = shallowRef<Line[]>([]);
watch(
  () => props.shown,
  (rows) => {
    drawn.value = rows.map((row, index) => Object.assign(drawn.value[index] ?? {}, { row }));
  },
  { immediate: true },
);

function nameOf({ row }: Line, index: number): string {
  const name = lines.value.cells.map((cell) => (cell.kind === 'text' ? row[cell.name] : '')).find(Boolean);
  return typeof name === 'string' ? name : `Item ${index + 1}`;
}

function set(next: Line[], kind: ChangeKind) {
  drawn.value = next;
  emit(
    'change',
    next.map(({ row }) => row),
    kind,
  );
}

const withCell = (row: Row, cell: ControlField, shown: unknown): Row => withValue(row, [cell.name], valueFor(cell, shown));

function write(line: Line, cell: ControlField, shown: unknown, kind: ChangeKind) {
  line.row = withCell(line.row, cell, shown);
  set(drawn.value.slice(), kind);
}

const list = useTemplateRef<{ $el: HTMLElement }>('list');
const adding = useTemplateRef<HTMLElement>('adding');

function remove(index: number) {
  set(
    drawn.value.filter((_line, at) => at !== index),
    'chosen',
  );
  // The button that was pressed goes with its line. The next takes its place, and after the last the one to add
  void nextTick(() => {
    const button = list.value?.$el.querySelectorAll<HTMLElement>('[data-remove]')[index];
    (button ?? adding.value?.querySelector<HTMLElement>('input'))?.focus();
  });
}

// ── The one to add ───────────────────────────────────────────────────────────

const rowsDrawn = () => drawn.value.map(({ row }) => row);
const fresh = shallowRef<Row>(newRow(lines.value, props.shown));
const isWritten = shallowRef(false);
/** Whether what is wrong with it is said, which it is once it was to be added */
const isTold = shallowRef(false);
const problemsInFresh = computed(() =>
  problemsWith(props.field, [...rowsDrawn(), fresh.value]).filter(({ row }) => row === drawn.value.length),
);

function writeFresh(cell: ControlField, shown: unknown) {
  fresh.value = withCell(fresh.value, cell, shown);
  isWritten.value = true;
}

function add() {
  isTold.value = problemsInFresh.value.length > 0;
  if (!isTold.value) {
    set([...drawn.value, { row: fresh.value }], 'chosen');
    fresh.value = newRow(lines.value, rowsDrawn());
    isWritten.value = false;
  }
  // To what is missing, or to the start of the next
  void nextTick(() => adding.value?.querySelector<HTMLElement>(isTold.value ? '[aria-invalid="true"]' : 'input')?.focus());
}

function onEnter(event: KeyboardEvent) {
  if (event.isComposing || !(event.target instanceof HTMLInputElement)) return;
  // It adds the line, and doesn't send the form around it
  event.preventDefault();
  event.stopPropagation();
  if (isWritten.value) add();
}

// What was written last is kept when the form goes away, as in any other field
onBeforeUnmount(() => {
  if (isWritten.value && problemsInFresh.value.length === 0) add();
});
</script>
