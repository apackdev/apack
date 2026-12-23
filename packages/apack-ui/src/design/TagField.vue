<template>
  <FieldFrame v-bind="frame">
    <ComboboxRoot
      v-model:open="isOpen"
      multiple
      ignore-filter
      open-on-click
      :reset-search-term-on-blur="false"
      :reset-search-term-on-select="false"
      :model-value="[...modelValue]"
      :disabled="disabled"
      @update:model-value="choose"
    >
      <ComboboxAnchor as-child>
        <div
          role="presentation"
          :class="[FIELD_BOX, fieldBorder(error), 'min-h-7 cursor-text flex-wrap gap-1 px-1 py-0.5 text-sm']"
          @click="focus"
        >
          <span
            v-for="name in modelValue"
            :key="name"
            class="inline-flex h-5 max-w-full items-center gap-0.5 rounded text-xs font-medium"
            :class="[disabled ? 'px-1.5' : 'pl-1.5', !colorOf(name) && 'bg-selected text-fg']"
            :style="styleOf(name)"
          >
            <span class="truncate">{{ name }}</span>
            <!-- The keys take one away with Backspace, or in the list, where it is checked -->
            <button
              v-if="!disabled"
              type="button"
              tabindex="-1"
              class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded opacity-70 hover:opacity-100"
              :aria-label="`Remove ${name}`"
              @click.stop="remove(name)"
            >
              <X :size="12" aria-hidden="true" />
            </button>
          </span>
          <ComboboxInput
            ref="input"
            v-model="query"
            v-bind="control"
            class="h-5 min-w-16 flex-1 bg-transparent px-1 text-fg outline-none placeholder:text-fg-subtle disabled:cursor-not-allowed"
            :aria-describedby="`${control['aria-describedby'] ?? ''} ${id}-chosen`.trim()"
            :placeholder="modelValue.length === 0 ? placeholder : undefined"
            @keydown="onKey"
          />
          <span :id="`${id}-chosen`" hidden>{{ modelValue.length === 0 ? 'None chosen' : `Chosen: ${modelValue.join(', ')}` }}</span>
        </div>
      </ComboboxAnchor>
      <ComboboxPortal>
        <ComboboxContent
          v-if="found.length > 0 || isNew"
          position="popper"
          align="start"
          :side-offset="4"
          :collision-padding="8"
          :aria-label="label"
          :class="[
            LIST,
            'max-h-[min(300px,var(--reka-combobox-content-available-height))] w-[var(--reka-combobox-trigger-width)] min-w-[180px]',
          ]"
        >
          <ComboboxViewport class="p-1">
            <ComboboxItem v-for="name in found" :key="name" :value="name" :class="LIST_ROW">
              <span class="h-2 w-2 shrink-0 rounded-full bg-fg-subtle" :style="{ background: colorOf(name) }" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate">{{ name }}</span>
              <Check :size="14" class="shrink-0 text-accent" :class="!modelValue.includes(name) && 'invisible'" aria-hidden="true" />
            </ComboboxItem>
            <ComboboxItem v-if="isNew" :key="`new ${typed}`" :value="typed" :class="LIST_ROW">
              <Plus :size="12" class="shrink-0 text-fg-muted" aria-hidden="true" />
              <span class="min-w-0 truncate">Add “{{ typed }}”</span>
            </ComboboxItem>
          </ComboboxViewport>
        </ComboboxContent>
      </ComboboxPortal>
    </ComboboxRoot>
  </FieldFrame>
</template>

<script lang="ts">
export interface TagOption {
  name: string;
  /** Any colour CSS knows */
  color?: string;
}
</script>

<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue';
import { ComboboxAnchor, ComboboxContent, ComboboxInput, ComboboxItem, ComboboxPortal, ComboboxRoot, ComboboxViewport } from 'reka-ui';
import { Check, Plus, X } from 'lucide-vue-next';
import FieldFrame from './internal/FieldFrame.vue';
import { LIST, LIST_ROW } from './internal/select-options.ts';
import { tint } from './internal/tint.ts';
import { FIELD_BOX, fieldBorder, useField, type FieldProps } from './internal/use-field.ts';
import { useReportedOpen } from './internal/use-reported-open.ts';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<
    FieldProps & {
      /** The names chosen, in the order they were */
      modelValue: readonly string[];
      options?: readonly TagOption[];
      /** Takes a name that isn't among the options */
      allowNew?: boolean;
      placeholder?: string;
    }
  >(),
  { options: () => [] },
);

const emit = defineEmits<{ 'update:modelValue': [names: string[]] }>();

const { id, frame, control } = useField(props);
const input = useTemplateRef<{ $el: HTMLInputElement }>('input');
const focus = () => input.value?.$el.focus();

const isOpen = ref(false);
useReportedOpen(() => isOpen.value);

const query = ref('');
const typed = computed(() => query.value.trim());
const isSame = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** What can be chosen, and what is chosen without being among it, so that the list can take that away again */
const names = computed(() => {
  const offered = props.options.map((option) => option.name);
  return [...offered, ...props.modelValue.filter((name) => !offered.includes(name))];
});
const found = computed(() => names.value.filter((name) => name.toLowerCase().includes(typed.value.toLowerCase())));
const isNew = computed(() => props.allowNew && typed.value !== '' && !names.value.some((name) => isSame(name, typed.value)));

const colorOf = (name: string) => props.options.find((option) => option.name === name)?.color;
const styleOf = (name: string) => {
  const color = colorOf(name);
  return color ? tint(color) : undefined;
};

/** The list answers with every name that is chosen then */
function choose(chosen: unknown) {
  query.value = '';
  if (Array.isArray(chosen)) emit('update:modelValue', chosen.map(String));
}

const remove = (name: string) =>
  emit(
    'update:modelValue',
    props.modelValue.filter((other) => other !== name),
  );

function onKey(event: KeyboardEvent) {
  if (event.isComposing) return;
  if (event.key === 'Backspace' && query.value === '' && !event.repeat) {
    const last = props.modelValue.at(-1);
    if (last !== undefined) remove(last);
  }
  // It is for the list alone: with nothing in it to choose, Enter would send the form
  if (event.key === 'Enter' && (isOpen.value || query.value !== '')) event.preventDefault();
}

defineExpose({ focus });
</script>
