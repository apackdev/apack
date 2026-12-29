<template>
  <FieldFrame v-bind="frame">
    <SearchableList
      v-if="searchable"
      v-model:open="isOpen"
      :rows="rows"
      :chosen="chosenKey"
      :label="label"
      :other="other"
      @choose="choose"
      @choose-other="chooseOther"
    >
      <!-- A combobox is named by its label and read out with what it holds, which a button with a label isn't -->
      <SelectButton
        role="combobox"
        v-bind="{ ...control, 'aria-label': label }"
        :chosen="chosen"
        :placeholder="placeholder"
        :size="size"
        :error="error"
        @keydown="openOnArrow"
      />
    </SearchableList>
    <SelectRoot v-else v-model:open="isOpen" :model-value="chosenKey" @update:model-value="choose($event as string)">
      <SelectTrigger as-child>
        <SelectButton
          ref="button"
          v-bind="{ ...control, 'aria-label': label }"
          :chosen="chosen"
          :placeholder="placeholder"
          :size="size"
          :error="error"
        />
      </SelectTrigger>
      <!-- reka-ui draws the options of a closed list too, out of sight -->
      <SelectPortal v-if="isOpen">
        <SelectContent
          position="popper"
          align="start"
          :side-offset="4"
          :collision-padding="8"
          :aria-label="label"
          :class="[
            LIST,
            'max-h-[min(400px,var(--reka-select-content-available-height))] min-w-[var(--reka-select-trigger-width)] max-w-[420px]',
          ]"
          @close-auto-focus="giveFocusBack"
        >
          <SelectViewport class="p-1">
            <template v-for="row in rows" :key="row.key">
              <div v-if="'heading' in row" class="truncate px-2 pb-0.5 pt-1.5 text-xs text-fg-subtle">{{ row.heading }}</div>
              <SelectItem v-else :value="row.key" :disabled="row.option.disabled" :text-value="row.option.label" :class="LIST_ROW">
                <SelectRowContent :option="row.option" :is-chosen="row.key === chosenKey" />
              </SelectItem>
            </template>
          </SelectViewport>
        </SelectContent>
      </SelectPortal>
    </SelectRoot>
  </FieldFrame>
</template>

<script lang="ts">
export type { SelectItems, SelectOption } from './internal/select-options.ts';
</script>

<script setup lang="ts" generic="T">
import { computed, ref, useTemplateRef, watch, type ComponentPublicInstance } from 'vue';
import { SelectContent, SelectItem, SelectPortal, SelectRoot, SelectTrigger, SelectViewport } from 'reka-ui';
import { useTrackedMenuOpen } from '@apackdev/sdk/fe';
import { giveFocus, showsFocus } from '../composables/keepFocus.ts';
import FieldFrame from './internal/FieldFrame.vue';
import SearchableList from './internal/SearchableList.vue';
import { LIST, LIST_ROW, optionAt, rowsOf, type SelectItems, type SelectOption } from './internal/select-options.ts';
import SelectButton from './internal/SelectButton.vue';
import SelectRowContent from './internal/SelectRowContent.vue';
import { useField, type FieldProps, type FieldSize } from './internal/use-field.ts';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<
    FieldProps & {
      modelValue: T | undefined;
      /** What there is to choose from, under headings where they part it. A value may be anything, `null` too */
      options: SelectItems<T>;
      /** What it says while nothing is chosen */
      placeholder?: string;
      size?: FieldSize;
      /** Offers a search over the options, for more of them than fit a glance */
      searchable?: boolean;
      /** With a search, what its words stand for when the person means none of the options: a name of their own, offered last */
      other?: (words: string) => SelectOption<T> | undefined;
    }
  >(),
  { placeholder: 'Choose…', size: 'md', other: undefined },
);

const emit = defineEmits<{ 'update:modelValue': [value: T] }>();

const { frame, control } = useField(props);

const isOpen = ref(false);
useTrackedMenuOpen(() => isOpen.value);

/** Of a list without a search. It has the focus once the list has closed, and not before where the mouse opened it */
const button = useTemplateRef<ComponentPublicInstance>('button');
let wasShown = false;
watch(
  isOpen,
  (open) => {
    if (open && button.value) wasShown = showsFocus(button.value.$el);
  },
  { flush: 'sync' },
);
function giveFocusBack(event: Event) {
  event.preventDefault();
  if (button.value) giveFocus(button.value.$el, { isShown: wasShown });
}

const rows = computed(() => rowsOf(props.options));
const chosenKey = computed(() => {
  const index = props.options.findIndex((item) => !('heading' in item) && item.value === props.modelValue);
  return index === -1 ? undefined : String(index);
});
const chosen = computed(() => optionAt(props.options, chosenKey.value));

function choose(key: string) {
  const option = optionAt(props.options, key);
  if (option) emit('update:modelValue', option.value);
}
function chooseOther(words: string) {
  const option = props.other?.(words);
  if (option) emit('update:modelValue', option.value);
}

/** The arrows open it, as they do any select */
function openOnArrow(event: KeyboardEvent) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  isOpen.value = true;
}
</script>
