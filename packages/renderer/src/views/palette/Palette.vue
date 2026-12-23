<template>
  <Dialog open bare size="lg" :title="NAME" @update:open="emit('close')">
    <div class="flex h-12 shrink-0 items-center gap-2.5 border-b border-line px-4">
      <Search :size="16" class="shrink-0 text-fg-subtle" aria-hidden="true" />
      <span v-if="within" class="inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-selected pl-2 pr-1 text-sm">
        {{ within.label }}
        <button
          type="button"
          :aria-label="`Search everything, not only ${within.label}`"
          class="rounded p-0.5 text-fg-muted hover:bg-hover hover:text-fg"
          @click="narrow(undefined)"
        >
          <X :size="12" aria-hidden="true" />
        </button>
      </span>
      <input
        ref="field"
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded="true"
        :aria-label="NAME"
        :aria-controls="listId"
        :aria-activedescendant="selected.row && rowId(selected.row)"
        :value="typed"
        :placeholder="within ? `Search ${within.label}` : 'Search, or type > for commands'"
        autocomplete="off"
        spellcheck="false"
        class="h-full min-w-0 flex-1 bg-transparent text-lg text-fg outline-none placeholder:text-fg-subtle"
        @input="type(($event.target as HTMLInputElement).value)"
        @keydown="onKey"
      />
      <Spinner v-if="isLooking" class="looking text-fg-subtle" />
    </div>

    <!-- A press on a row leaves the focus in the field, where the keys are heard -->
    <div :id="listId" role="listbox" :aria-label="NAME" class="min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5 empty:hidden">
      <div v-for="group in groups" :key="group.key" role="group" :aria-labelledby="rowId(group.key)">
        <div :id="rowId(group.key)" class="truncate px-2.5 pb-1 pt-2.5 text-xs text-fg-subtle">{{ group.label }}</div>
        <button
          v-for="row in group.rows"
          :id="rowId(row.key)"
          :key="row.key"
          type="button"
          role="option"
          tabindex="-1"
          :aria-selected="row.key === selected.row"
          :aria-label="row.detail ? `${row.title}, ${row.detail}` : row.title"
          :aria-keyshortcuts="row.shortcut && ariaShortcut(row.shortcut)"
          class="flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-base first-of-type:scroll-mt-8"
          :class="{ 'bg-selected': row.key === selected.row }"
          @mousedown.prevent
          @pointermove="selected = selectRow(groups, row.key)"
          @click="choose(row)"
        >
          <span class="flex w-4 shrink-0 justify-center text-fg-muted" aria-hidden="true"><slot name="icon" :row="row" /></span>
          <Highlight
            :text="row.title"
            :ranges="row.titleMarks"
            :query="row.choice.kind === 'more' ? undefined : text"
            class="truncate"
            :class="row.detail ? 'max-w-[60%] shrink-0' : 'min-w-0 flex-1'"
          />
          <Highlight
            v-if="row.detail"
            :text="row.detail"
            :ranges="row.detailMarks"
            :query="text"
            class="min-w-0 flex-1 truncate text-sm text-fg-muted"
          />
          <Kbd v-if="row.shortcut" :shortcut="row.shortcut" />
        </button>
      </div>
    </div>
    <p v-if="groups.length === 0 && !isLooking" class="px-4 py-8 text-center text-fg-muted">{{ nothing }}</p>
    <ul v-if="problems.length > 0" class="shrink-0 border-t border-line px-4 py-2 text-sm text-fg-muted">
      <li v-for="problem in problems" :key="problem" class="break-words">{{ problem }}</li>
    </ul>
    <p role="status" class="sr-only">{{ isLooking ? '' : count > 0 ? formatCount(count, 'result') : nothing }}</p>
  </Dialog>
</template>

<script setup lang="ts">
// Everything a person can do and find, one keystroke away: commands, places, what needs them, and what every feature
// finds for what they type.
import { computed, onScopeDispose, ref, shallowRef, useId, useTemplateRef, watch } from 'vue';
import { Search, X } from 'lucide-vue-next';
import {
  COMMANDS,
  createSearch,
  keepSelection,
  moveSelection,
  paletteGroups,
  searched,
  selectRow,
  selectTop,
  type AskSource,
  type PaletteChoice,
  type PaletteRow,
  type SearchSource,
  type SourceAnswer,
  type WindowAttention,
  type WindowCommand,
} from '@apackdev/host/fe';
import { ariaShortcut } from '@apackdev/sdk/utils/pure';
import Dialog from '@apackdev/ui/design/Dialog';
import Highlight from '@apackdev/ui/design/Highlight';
import Kbd from '@apackdev/ui/design/Kbd';
import Spinner from '@apackdev/ui/design/Spinner';
import { formatCount } from '@apackdev/ui/format';

const NAME = 'Search everything';

const props = defineProps<{
  commands: readonly WindowCommand[];
  surfaces: readonly { readonly ref: string; readonly label: string }[];
  /** The surface that is open, by its ref */
  open: string;
  attention: readonly WindowAttention[];
  /** The features that can be searched */
  sources: readonly SearchSource[];
  ask: AskSource;
  /** How much a command or a surface was used, by its key */
  weight: (key: string) => number;
  /** What it is narrowed to when it opens */
  startWithin?: SearchSource;
}>();

const emit = defineEmits<{ choose: [choice: PaletteChoice]; close: [] }>();

defineSlots<{ /** What a row is of, at its start */ icon?(scope: { row: PaletteRow }): unknown }>();

const field = useTemplateRef<HTMLInputElement>('field');
const listId = useId();
/** A key may have a space in it, which would end the id */
const rowId = (key: string) => `${listId}-${encodeURIComponent(key)}`;

const typed = ref('');
const text = computed(() => typed.value.trim());
const within = shallowRef(props.startWithin);

const answers = shallowRef<readonly SourceAnswer[]>([]);
const search = createSearch(
  (...asked) => props.ask(...asked),
  (now) => (answers.value = now),
);
onScopeDispose(() => search.stop());
watch(
  [text, within, () => props.sources],
  () => {
    const { sources, limit } = searched(props.sources, { text: text.value, within: within.value });
    search.look(sources, { text: text.value, limit });
  },
  { immediate: true },
);

const isLooking = computed(() => answers.value.some((answer) => answer.isLooking));
const problems = computed(() =>
  answers.value.flatMap(({ source, failed }) => (failed === undefined ? [] : [`${source.label} could not be searched: ${failed}`])),
);
const groups = computed(() => {
  const { commands, surfaces, open, attention, weight } = props;
  return paletteGroups({ text: text.value, within: within.value, commands, surfaces, open, attention, weight, answers: answers.value });
});
const count = computed(() => groups.value.reduce((sum, { rows }) => sum + rows.filter(({ choice }) => choice.kind !== 'more').length, 0));
const nothing = computed(() => (text.value ? `Nothing found for “${text.value}”` : 'Type what to look for'));

const selected = shallowRef(selectTop([]));
watch(
  [groups, text, within],
  ([now, ...asked], [, ...before]) => {
    const isSameList = asked.every((part, index) => part === before[index]);
    selected.value = isSameList ? keepSelection(now, selected.value) : selectTop(now);
  },
  { immediate: true },
);
watch(
  () => selected.value.row,
  (row) => row && document.getElementById(rowId(row))?.scrollIntoView({ block: 'nearest' }),
  { flush: 'post' },
);

function narrow(to: SearchSource | undefined) {
  within.value = to;
  field.value?.focus();
}

function type(value: string) {
  const isForCommands = !within.value && value.startsWith('>');
  if (isForCommands) narrow(COMMANDS);
  typed.value = isForCommands ? value.slice(1) : value;
}

function choose({ choice }: PaletteRow) {
  if (choice.kind === 'more') narrow(choice.within);
  else emit('choose', choice);
}

function onKey(event: KeyboardEvent) {
  // With one of these held it is a shortcut, or moves in the text. What is being composed takes its own arrows and Enter
  if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    selected.value = moveSelection(groups.value, selected.value, event.key === 'ArrowDown' ? 1 : -1);
  } else if (event.key === 'Enter') {
    const row = groups.value.flatMap(({ rows }) => rows).find(({ key }) => key === selected.value.row);
    if (row) choose(row);
  } else if (event.key === 'Backspace' && typed.value === '' && within.value) {
    narrow(undefined);
  } else return;
  event.preventDefault();
}
</script>

<style scoped>
/* Most answers come before anyone would see that they were waited for */
.looking {
  animation:
    spin 1s linear infinite,
    appear 200ms ease 250ms backwards;
}

@keyframes appear {
  from {
    opacity: 0;
  }
}
</style>
