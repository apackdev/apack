<template>
  <div class="flex flex-col gap-3 bg-surface px-3 pb-3 pt-2">
    <TextField ref="name" v-model="typed" label="Name in the code" :error="problem" />
    <Select :model-value="param.kind" label="Kind" :options="KINDS" @update:model-value="emit('change', withKind(param, $event))" />
    <TagField
      v-if="param.kind === 'choice'"
      :model-value="(param.schema.enum ?? []).map(String)"
      label="Choices"
      allow-new
      placeholder="Type one and press Enter"
      @update:model-value="change({ enum: $event })"
    />
    <TextField
      :model-value="param.schema.title ?? ''"
      label="Name to show"
      :placeholder="labelOf(param.name, {})"
      @update:model-value="change({ title: $event || undefined })"
    />
    <TextArea
      :model-value="param.schema.description ?? ''"
      label="Description"
      :rows="1"
      @update:model-value="change({ description: $event || undefined })"
    />
    <Switch
      :model-value="param.isRequired"
      :label="isAnswer ? 'It is always there' : 'It has to be given'"
      @update:model-value="setRequired"
    />
    <SchemaForm
      v-if="!isAnswer && !param.isRequired"
      :schema="startSchema"
      :model-value="{ start: param.schema.default }"
      @update:model-value="change({ default: $event.start })"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue';
import type { ParamSchema } from '@apackdev/sdk/define';
import SchemaForm from '@apackdev/ui/components/SchemaForm';
import Select from '@apackdev/ui/design/Select';
import Switch from '@apackdev/ui/design/Switch';
import TagField from '@apackdev/ui/design/TagField';
import TextArea from '@apackdev/ui/design/TextArea';
import TextField from '@apackdev/ui/design/TextField';
import { labelOf, PARAM_KINDS, problemWithName, withKind, type Param, type ParamKind } from '../model/params.ts';

/** One of the values a script takes, or answers. A name that can't be stays in its field, with why, and isn't taken */
const props = defineProps<{ param: Param; others: readonly string[]; isAnswer?: boolean; isNew?: boolean }>();
const emit = defineEmits<{ change: [param: Param] }>();

const KINDS = (Object.keys(PARAM_KINDS) as ParamKind[]).map((value) => ({ value, label: PARAM_KINDS[value].label }));

const typed = ref(props.param.name);
watch(
  () => props.param.name,
  (name) => {
    typed.value = name;
  },
);
const problem = computed(() => problemWithName(typed.value, props.others));
watch(typed, (name) => {
  if (!problem.value && name !== props.param.name) emit('change', { ...props.param, name });
});

const nameField = useTemplateRef('name');
onMounted(async () => {
  if (!props.isNew) return;
  await nextTick();
  nameField.value?.focus();
  nameField.value?.select();
});

/** Changes what its schema says, and leaves out what is said to be nothing */
function change(said: Partial<ParamSchema>, more: Partial<Param> = {}) {
  const schema = Object.fromEntries(Object.entries({ ...props.param.schema, ...said }).filter(([, value]) => value !== undefined));
  emit('change', { ...props.param, ...more, schema });
}

/** What has to be given is never what it would be otherwise */
const setRequired = (isRequired: boolean) => change(isRequired ? { default: undefined } : {}, { isRequired });

const startSchema = computed(() => {
  const kind = Object.entries(props.param.schema).filter(([key]) => key !== 'default' && key !== 'description');
  return { type: 'object', properties: { start: { ...Object.fromEntries(kind), title: 'When nothing is given' } } };
});
</script>
