<template>
  <!-- It only listens to the focus leaving it -->
  <div ref="field" role="presentation" class="relative flex min-w-0 flex-col gap-2" @focusout="onLeave">
    <PathField v-if="isPath" :label="label" :model-value="String(value)" @update:model-value="emit('change', $event)" />
    <SchemaForm
      v-else
      :schema="form"
      :model-value="{ [name]: value ?? schema.default }"
      @update:model-value="emit('change', $event[name])"
    />
    <p v-if="problem" class="text-xs text-warning">{{ problem }}</p>
    <SchemaForm
      v-if="isPath && hasFallback"
      class="border-l-2 border-line pl-3"
      :schema="formOf({ ...schema, title: 'If it is missing', description: undefined })"
      :model-value="{ [name]: fallback }"
      @update:model-value="emit('fallback', $event[name])"
    />
    <div v-if="isPath || paths.length > 0" class="absolute -top-0.5 right-0">
      <Menu v-if="isPath" :items="aboutIt" align="end">
        <IconButton :icon="Braces" :label="`How it is taken from before: ${label}`" size="sm" tone="accent" />
      </Menu>
      <Picker v-else :label="`Take it from before: ${label}`" :options="pathOptions(paths)" @pick="take">
        <IconButton :icon="Braces" :label="`Take it from before: ${label}`" size="sm" />
      </Picker>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import type { ParamSchema } from '@apackdev/sdk/define';
import SchemaForm, { type JsonSchema } from '@apackdev/ui/components/SchemaForm';
import IconButton from '@apackdev/ui/design/IconButton';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';
import Picker from '@apackdev/ui/design/Picker';
import { Braces, Pencil, TextCursorInput } from 'lucide-vue-next';
import { labelOf } from '#features/scripts/model/params.ts';
import { useEditor } from '../editor/use-editor.ts';
import { pathOptions } from './path-options.ts';
import PathField from './PathField.vue';

/** One value a step is given: said here, or taken from what happened before. A text may hold such values among its words */
const props = defineProps<{
  name: string;
  schema: ParamSchema;
  value: unknown;
  problem?: string;
  /** Whether it can be said what it is when what it is taken from holds nothing, and what that is */
  takesFallback?: boolean;
  fallback?: unknown;
}>();
const emit = defineEmits<{ change: [value: unknown]; fallback: [value: unknown] }>();

const { paths } = useEditor();
const label = computed(() => labelOf(props.name, props.schema));

/** What is needed is said by the flow's problems: here an emptied field is one with nothing in it */
const formOf = (schema: ParamSchema): JsonSchema => ({
  type: 'object',
  properties: { [props.name]: { ...schema, ...(schema.enum && { 'x-placeholder': schema['x-placeholder'] ?? 'Choose…' }) } },
});
const form = computed(() => formOf(props.schema));
const isText = computed(
  () =>
    props.schema.type === 'string'
    && !props.schema.enum
    && !props.schema.examples
    && ['textarea', undefined].includes(props.schema['x-control'] as string | undefined),
);

const startsAsPath = () => typeof props.value === 'string' && props.value.trim().startsWith('$.');
/** It turns into the one or the other once the person is elsewhere, and not under what they are writing */
const isPath = ref(startsAsPath());
const settle = () => {
  isPath.value = startsAsPath();
};
const field = useTemplateRef<HTMLElement>('field');
watch(
  () => props.value,
  () => {
    if (!field.value?.contains(document.activeElement)) settle();
  },
);
function onLeave({ relatedTarget }: FocusEvent) {
  if (!field.value?.contains(relatedTarget as Node | null)) settle();
}

const control = () => field.value?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea, [role="combobox"]');

/** Another value, which may ask for the other kind of field */
async function turnInto(value: unknown) {
  emit('change', value);
  await nextTick();
  settle();
  await nextTick();
  control()?.focus();
}

/** Puts it where the cursor is among the words of a text, or else in place of what is there */
function take(path: string) {
  const { value } = props;
  if (!isText.value || typeof value !== 'string' || value === '') return turnInto(path);
  const written = control() as HTMLInputElement | null;
  const [from, to] = [written?.selectionStart ?? value.length, written?.selectionEnd ?? value.length];
  return turnInto(`${value.slice(0, from)}{{ ${path} }}${value.slice(to)}`);
}

const isFallbackAsked = ref(false);
const hasFallback = computed(() => isFallbackAsked.value || props.fallback !== undefined);

const aboutIt = (): MenuItem[] => [
  { label: 'Write it here instead', icon: Pencil, run: () => void turnInto(undefined) },
  ...(isText.value
    ? [{ label: 'Write words around it', icon: TextCursorInput, run: () => void turnInto(`{{ ${String(props.value).trim()} }}`) }]
    : []),
  ...(props.takesFallback
    ? [
        {
          label: 'Use something else if it is missing',
          checked: hasFallback.value,
          run() {
            if (hasFallback.value) emit('fallback', undefined);
            isFallbackAsked.value = !hasFallback.value;
          },
        },
      ]
    : []),
];
</script>
