<template>
  <div ref="root" class="@container flex min-w-0 flex-col" :class="isCards ? 'gap-6' : 'gap-5'">
    <Section
      v-for="(part, index) in drawn"
      :key="index"
      :title="part.title"
      :help="part.help"
      :frame="!isCards ? 'none' : 'component' in part ? 'padded' : 'lined'"
      :query="query"
    >
      <slot v-if="'component' in part" name="part" :component="part.component" />
      <template v-for="row in part.rows" v-else :key="row.path.join('\n')">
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
          :problem="problemOf?.(row.path)"
          :pause="save && PAUSE_MS"
          :is-beside="isCards"
          :query="query"
        />
      </template>
    </Section>
    <slot v-if="drawn.length === 0" name="empty" />
  </div>
</template>

<script lang="ts">
import { readForm, searchForm, type FormLayout, type JsonSchema } from './internal/schema-fields.ts';

export { startOf, type FormLayout, type JsonSchema } from './internal/schema-fields.ts';

/** What a search finds in the form of this schema, by name: a part that is called so, and in the others each field */
export function foundInForm(query: string, schema: JsonSchema, layout?: FormLayout): string[] {
  const parts = readForm(schema, layout);
  return searchForm(parts, query).flatMap((part) => {
    if ('component' in part || (part.title && parts.includes(part))) return part.title ?? [];
    return part.rows.flatMap((row) => ('field' in row ? row.field.label : []));
  });
}

/** How long typing rests before a form that saves by itself saves it */
const PAUSE_MS = 500;
</script>

<script setup lang="ts">
import { computed, nextTick, shallowRef, useTemplateRef, watch } from 'vue';
import type { SettingsWriteResult } from '@apackdev/sdk/types';
import Highlight from '../design/Highlight.vue';
import Section from '../design/Section.vue';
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
    /** What is wrong with what a field holds that only the owner can tell: something else holds it too */
    problemOf?: (path: FieldPath) => string | undefined;
    /** Shows only what a search finds, with its words marked */
    query?: string;
    /** `cards` for a page: each part in a frame, and a control beside its name. `plain` for a panel or a dialog */
    variant?: 'plain' | 'cards';
  }>(),
  { variant: 'plain', layout: undefined, defaults: undefined, save: undefined, reset: undefined, problemOf: undefined, query: undefined },
);

const emit = defineEmits<{ 'update:modelValue': [value: Record<string, unknown>] }>();

defineSlots<{
  /** A part its layout names a component for */
  part?(scope: { component: string }): unknown;
  /** In its place when it has nothing to ask, or a search finds nothing in it */
  empty?(): unknown;
}>();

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
