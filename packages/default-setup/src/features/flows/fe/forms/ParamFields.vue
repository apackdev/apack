<template>
  <div class="flex flex-col gap-4">
    <ValueField
      v-for="[name, param] in Object.entries(schema.properties)"
      :key="name"
      :name="name"
      :schema="param"
      :value="step.params?.[name]"
      :problem="problems.find((problem) => problem.param === name)?.text"
      takes-fallback
      :fallback="step.fallbacks?.[name]"
      @change="write('params', name, $event)"
      @fallback="write('fallbacks', name, $event)"
    />
    <p v-if="Object.keys(schema.properties).length === 0" class="text-sm text-fg-subtle">This step has no inputs.</p>
    <p v-for="name in left" :key="name" class="flex items-center gap-2 text-xs text-fg-subtle">
      <span class="min-w-0 flex-1">“{{ name }}” is no longer an input.</span>
      <Button size="sm" variant="ghost" @click="drop(name)">Remove</Button>
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { ActionStep, ModelStep, PackStep } from '@apackdev/sdk/define';
import Button from '@apackdev/ui/design/Button';
import { paramsTakenBy } from '../../model/catalog.ts';
import { patchParam } from '../../model/edits.ts';
import { useEditor } from '../editor/use-editor.ts';
import ValueField from './ValueField.vue';

/** What the script of a step takes, each filled in here or taken from before */
const props = defineProps<{ step: ActionStep | ModelStep | PackStep }>();

const { document, catalog, problems: all, edit } = useEditor();
const schema = computed(() => paramsTakenBy(catalog.value, props.step));
const problems = computed(() => all.value.get(props.step.id) ?? []);
/** What is still handed to a script that takes it no more */
const left = computed(() =>
  [...new Set([...Object.keys(props.step.params ?? {}), ...Object.keys(props.step.fallbacks ?? {})])].filter(
    (name) => !Object.hasOwn(schema.value.properties, name),
  ),
);

const write = (of: 'params' | 'fallbacks', name: string, value: unknown) =>
  edit(patchParam(document.value, props.step.id, of, name, value), `${props.step.id} ${of} ${name}`);
const drop = (name: string) =>
  edit(patchParam(patchParam(document.value, props.step.id, 'params', name, undefined), props.step.id, 'fallbacks', name, undefined));
</script>
