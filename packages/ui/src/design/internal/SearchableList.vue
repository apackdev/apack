<template>
  <PopoverRoot :open="open" @update:open="emit('update:open', $event)">
    <PopoverTrigger as-child><slot /></PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        :align="wide ? 'center' : 'start'"
        :side-offset="4"
        :collision-padding="8"
        :class="[
          LIST,
          'max-h-[min(400px,var(--reka-popover-content-available-height))]',
          wide ? 'w-[320px]' : 'w-[max(var(--reka-popover-trigger-width),220px)]',
        ]"
        @interact-outside="leave"
        @close-auto-focus="giveFocusBack"
      >
        <ListboxRoot :model-value="chosen" highlight-on-hover class="flex min-h-0 flex-1 flex-col" @update:model-value="choose">
          <div class="flex shrink-0 items-center gap-2 border-b border-line px-3">
            <Search :size="14" class="shrink-0 text-fg-subtle" aria-hidden="true" />
            <ListboxFilter
              v-model="query"
              auto-focus
              :aria-label="`Search ${label}`"
              placeholder="Search"
              class="h-8 w-full min-w-0 bg-transparent text-sm text-fg outline-none placeholder:text-fg-subtle"
            />
          </div>
          <ListboxContent :aria-label="label" class="min-h-0 flex-1 overflow-y-auto p-1">
            <template v-for="row in found" :key="row.key">
              <div v-if="'heading' in row" class="truncate px-2 pb-0.5 pt-1.5 text-xs text-fg-subtle">{{ row.heading }}</div>
              <ListboxItem v-else :value="row.key" :disabled="row.option.disabled" :class="LIST_ROW">
                <SelectRowContent :option="row.option" :is-chosen="row.key === chosen" />
              </ListboxItem>
            </template>
            <p v-if="found.length === 0" class="px-2 py-3 text-center text-sm text-fg-subtle">Nothing matches “{{ query }}”</p>
          </ListboxContent>
        </ListboxRoot>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  ListboxContent,
  ListboxFilter,
  ListboxItem,
  ListboxRoot,
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from 'reka-ui';
import { Search } from 'lucide-vue-next';
import { LIST, LIST_ROW, type SelectRow, type ShownOption } from './select-options.ts';
import SelectRowContent from './SelectRowContent.vue';
import { useFocusBack } from './use-focus-back.ts';

/** A list of so many options that it takes a search, under the button in its slot */
const props = defineProps<{
  open: boolean;
  rows: readonly SelectRow[];
  chosen: string | undefined;
  label: string;
  /** What the words of a search are themselves an option for, if they are, which is then the last */
  other?: (words: string) => ShownOption | undefined;
  /** Its button is too small to say how wide it is */
  wide?: boolean;
}>();
const emit = defineEmits<{
  'update:open': [open: boolean];
  'choose': [key: string];
  'choose-other': [words: string];
  /** It is gone, and its button has the focus or is about to */
  'closed': [];
}>();

/** The key of the option that a search is itself */
const OTHER = 'other';

const query = ref('');
watch(
  () => props.open,
  (open) => {
    if (open) query.value = '';
  },
);

const { leave, giveBack } = useFocusBack(() => props.open);
function giveFocusBack(event: Event) {
  giveBack(event);
  emit('closed');
}

const found = computed(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return props.rows;
  const matches = (row: SelectRow) => {
    if ('heading' in row) return true;
    const text = `${row.option.label} ${row.option.description ?? ''}`.toLowerCase();
    return words.every((word) => text.includes(word));
  };
  const rows = props.rows.filter(matches);
  const other = props.other?.(query.value.trim());
  return [
    // A heading stands over what follows it, so one that is left with nothing goes
    ...rows.filter((row, index) => !('heading' in row) || (rows[index + 1] && !('heading' in rows[index + 1]))),
    ...(other ? [{ key: OTHER, option: other }] : []),
  ];
});

function choose(key: unknown) {
  if (key === OTHER) emit('choose-other', query.value.trim());
  // The one chosen already is chosen again as nothing
  else if (typeof key === 'string') emit('choose', key);
  emit('update:open', false);
}
</script>
