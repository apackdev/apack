<template>
  <div class="flex flex-col gap-4 p-3">
    <TextArea
      :model-value="description ?? ''"
      label="Description"
      :rows="2"
      placeholder="What this script does"
      @update:model-value="description = $event || undefined"
    />
    <Select
      :model-value="category"
      label="Category"
      :options="categoryOptions"
      :searchable="categories.length > 10"
      @update:model-value="setCategory"
    />
    <ScriptParams v-model="params" label="Inputs" hint="Filled in wherever the script is used. The code reads each one as params.name." />
    <ScriptParams
      v-model="answer"
      label="Output"
      :hint="
        kind === 'prompt'
          ? 'If you add any, the model answers with these instead of text.'
          : 'What later steps of a flow can choose from its result.'
      "
      is-answer
    />
    <slot />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { ParamSchema, ParamsSchema } from '@apackdev/sdk/define';
import { ask } from '@apackdev/sdk/fe';
import Select, { type SelectItems } from '@apackdev/ui/design/Select';
import TextArea from '@apackdev/ui/design/TextArea';
import { Plus } from 'lucide-vue-next';
import type { ScriptFields } from '../model/items.ts';
import { NO_PARAMS } from '../model/params.ts';
import ScriptParams from './ScriptParams.vue';

/** Everything of a script but its name and its code */
const props = defineProps<{ kind: ScriptFields['kind']; categories: readonly string[] }>();
const description = defineModel<string>('description');
const category = defineModel<string>('category', { required: true });
const params = defineModel<ParamsSchema>('params', { required: true });
const output = defineModel<ParamSchema>('output');

defineSlots<{ /** What there is to say of it beside, last */ default?(): unknown }>();

const NEW = Symbol('new');
const categoryOptions = computed((): SelectItems<string | typeof NEW> => [
  ...[...new Set([...props.categories, category.value])].map((name) => ({ value: name, label: name })),
  { value: NEW, label: 'New category…', icon: Plus },
]);
async function setCategory(chosen: string | typeof NEW) {
  const name = chosen === NEW ? await ask({ title: 'New category', label: 'Name', action: 'Add' }) : chosen;
  if (name) category.value = name;
}

/** Without any part named there is nothing to say of what it answers */
const answer = computed({
  get: () => (output.value as ParamsSchema | undefined) ?? NO_PARAMS,
  set: (schema) => {
    output.value = Object.keys(schema.properties ?? {}).length > 0 || schema.type !== 'object' ? schema : undefined;
  },
});
</script>
