<template>
  <Select
    searchable
    :label="label"
    :hide-label="hideLabel"
    :size="size"
    :hint="known && `${known.from} · ${aboutPath(known)}`"
    placeholder="Choose what is read…"
    :model-value="modelValue || undefined"
    :options="options"
    :other="asPath"
    @update:model-value="$event && emit('update:modelValue', $event)"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import Select, { type SelectOption } from '@apackdev/ui/design/Select';
import { parsePath } from '../../model/paths.ts';
import { findPath } from '../../model/shapes.ts';
import { useEditor } from '../editor/use-editor.ts';
import { aboutPath, pathOptions } from './path-options.ts';

/** A value from what happened or from a step before, by its path. One that isn't offered can be written in the search */
const props = defineProps<{ label: string; hideLabel?: boolean; size?: 'sm' | 'md'; modelValue: string }>();
const emit = defineEmits<{ 'update:modelValue': [path: string] }>();

const { paths } = useEditor();

const path = computed(() => props.modelValue.trim());
const known = computed(() => findPath(paths.value, path.value));

const asPath = (words: string): SelectOption<string> | undefined => (parsePath(words) ? { value: words, label: words } : undefined);
const options = computed(() => {
  const offered = pathOptions(paths.value);
  const isOffered = path.value === '' || paths.value.some((option) => option.path === path.value);
  return isOffered ? offered : [{ value: props.modelValue, label: known.value?.label ?? path.value }, ...offered];
});
</script>
