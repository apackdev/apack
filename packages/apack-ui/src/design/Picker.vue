<template>
  <SearchableList
    v-model:open="isOpen"
    :rows="rows"
    :chosen="undefined"
    :label="label"
    :other="other"
    wide
    @choose="picked = optionAt(options, $event)"
    @choose-other="picked = other?.($event)"
    @closed="onClosed"
  >
    <slot />
  </SearchableList>
</template>

<script lang="ts">
export type { SelectItems, SelectOption } from './internal/select-options.ts';
</script>

<script setup lang="ts" generic="T">
import { computed, ref } from 'vue';
import SearchableList from './internal/SearchableList.vue';
import { optionAt, rowsOf, type SelectItems, type SelectOption } from './internal/select-options.ts';
import { useReportedOpen } from './internal/use-reported-open.ts';

/**
 * A list under a button, with a search over it: a menu for more than a menu holds. What is picked is something to do or to
 * add. For a value that stays chosen take a `Select`.
 */
const props = defineProps<{
  /** What is picked in it, for a screen reader: `Add a step` */
  label: string;
  options: SelectItems<T>;
  /** What the words of a search stand for when the person means none of the options, offered last */
  other?: (words: string) => SelectOption<T> | undefined;
}>();
/** Once the button has the focus again, which what was picked may take elsewhere */
const emit = defineEmits<{ pick: [value: T] }>();
defineSlots<{ /** The one button that opens it */ default(): unknown }>();

const isOpen = ref(false);
useReportedOpen(() => isOpen.value);

const rows = computed(() => rowsOf(props.options));

let picked: SelectOption<T> | undefined;
function onClosed() {
  const option = picked;
  picked = undefined;
  if (option) queueMicrotask(() => emit('pick', option.value));
}
</script>
