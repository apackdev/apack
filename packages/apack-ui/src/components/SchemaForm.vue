<template>
  <div ref="root" class="@container flex min-w-0 flex-col" :class="isCards ? 'gap-6' : 'gap-5'">
    <section v-for="(part, index) in drawn" :key="index" :aria-labelledby="part.title && `${id}-${index}`" class="min-w-0">
      <h3 v-if="part.title" :id="`${id}-${index}`" class="text-sm font-semibold text-fg">
        <Highlight :text="part.title" :query="query" />
      </h3>
      <p v-if="part.help" class="mt-0.5 max-w-prose text-xs text-fg-subtle"><Highlight :text="part.help" :query="query" /></p>
      <div v-if="'component' in part" class="min-w-0" :class="[(part.title || part.help) && 'mt-2', isCards && [CARD, 'p-4']]">
        <slot name="part" :component="part.component" />
      </div>
      <div
        v-else
        class="flex min-w-0 flex-col"
        :class="[(part.title || part.help) && 'mt-2', isCards ? [CARD, 'divide-y divide-line'] : 'gap-4']"
      >
        <template v-for="row in part.rows" :key="row.path.join('\n')">
          <div v-if="'heading' in row" :class="isCards && 'px-4 py-3'" :style="indentOf(row)">
            <h4 class="text-sm font-medium text-fg-muted"><Highlight :text="row.heading" :query="query" /></h4>
            <p v-if="row.help" class="max-w-prose text-xs text-fg-subtle"><Highlight :text="row.help" :query="query" /></p>
          </div>
          <SchemaFieldRow
            v-else
            ref="rows"
            :class="isCards && 'px-4 py-3'"
            :style="indentOf(row)"
            :field="row.field"
            :value="valueAt(held, row.path)"
            :store="(value) => store(row.path, value)"
            :reset="reset && (() => reset!(row.path))"
            :pause="save && PAUSE_MS"
            :is-beside="isCards"
            :query="query"
          />
        </template>
      </div>
    </section>
  </div>
</template>

<script lang="ts">
import { readForm, searchForm, type FormLayout, type JsonSchema } from './internal/schema-fields.ts';

export { startOf, type FormLayout, type JsonSchema } from './internal/schema-fields.ts';

/** Whether a search finds anything in the form of this schema, for a page that lists the forms of several owners */
export const isFoundInForm = (query: string, schema: JsonSchema, layout?: FormLayout): boolean =>
  searchForm(readForm(schema, layout), query).length > 0;

/** How long typing rests before a form that saves by itself saves it */
const PAUSE_MS = 500;
const CARD = 'rounded-lg border border-line';
</script>

<script setup lang="ts">
import { computed, nextTick, shallowRef, useId, useTemplateRef, watch } from 'vue';
import type { SettingsWriteResult } from '@apackdev/sdk/types';
import Highlight from '../design/Highlight.vue';
import { valueAt, withValue, type FieldPath, type FormRow } from './internal/schema-fields.ts';
import SchemaFieldRow from './internal/SchemaFieldRow.vue';

/**
 * A form drawn from a JSON Schema: each property is asked for by the control its type and its `x-control` call for, under
 * its `title`, with its `description` below. Without `save` the owner holds what is written, and gets it once nothing is
 * wrong with it; whether everything is there to go on with is asked of `check()`. With `save` each field is saved by itself.
 */
const props = withDefaults(
  defineProps<{
    schema: JsonSchema;
    /** What the form holds: an object as the schema describes it */
    modelValue: unknown;
    /** The parts it is drawn in. What they leave out comes last, so nothing is lost by being forgotten */
    layout?: FormLayout;
    /** What each field is as long as nobody says otherwise, where that isn't in the schema */
    defaults?: unknown;
    /** Saves one field, and says beside it why it couldn't be */
    save?: (path: FieldPath, value: unknown) => Promise<SettingsWriteResult>;
    /** Makes one field its default again, which a button beside each that isn't then offers */
    reset?: (path: FieldPath) => Promise<SettingsWriteResult>;
    /** Shows only what a search finds, with its words marked */
    query?: string;
    /** `cards` for a page: each part in a frame, and a control beside its name. `plain` for a panel or a dialog */
    variant?: 'plain' | 'cards';
  }>(),
  { variant: 'plain', layout: undefined, defaults: undefined, save: undefined, reset: undefined, query: undefined },
);

const emit = defineEmits<{ 'update:modelValue': [value: Record<string, unknown>] }>();

defineSlots<{ /** A part its layout names a component for */ part?(scope: { component: string }): unknown }>();

const id = useId();
const isCards = computed(() => props.variant === 'cards');
const parts = computed(() => readForm(props.schema, props.layout, props.defaults));
const drawn = computed(() => (props.query?.trim() ? searchForm(parts.value, props.query) : parts.value));
const indentOf = ({ depth }: FormRow) => (depth > 0 ? { marginLeft: `${depth * 16}px` } : undefined);

// What is held by now, for two fields that change before the owner has answered the first
const held = shallowRef(props.modelValue);
watch(
  () => props.modelValue,
  (value) => {
    held.value = value;
  },
);

function store(path: FieldPath, value: unknown): Promise<SettingsWriteResult> {
  if (props.save) return value === undefined && props.reset ? props.reset(path) : props.save(path, value);
  const next = withValue(held.value, path, value);
  held.value = next;
  emit('update:modelValue', next);
  return Promise.resolve({ status: 'saved' });
}

const root = useTemplateRef<HTMLElement>('root');
const rows = useTemplateRef<InstanceType<typeof SchemaFieldRow>[]>('rows');

defineExpose({
  /** Whether nothing is wrong with any of its fields. What is wrong is said beside each, and the first gets the focus */
  check(): boolean {
    const answers = rows.value?.map((row) => row.check()) ?? [];
    const isRight = answers.every(Boolean);
    if (!isRight) void nextTick(() => root.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
    return isRight;
  },
});
</script>
