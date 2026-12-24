<template>
  <ScriptChoice
    kind="prompt"
    :scripts="catalog.prompts"
    none="None (write your own)"
    :model-value="step.prompt"
    @update:model-value="patch(step.id, { prompt: $event })"
  />
  <ParamFields v-if="scriptOf(catalog, step)" :step="step" />
  <ValueField
    v-else-if="!step.prompt"
    name="text"
    :schema="{ 'type': 'string', 'title': 'What to ask', 'x-control': 'textarea' }"
    :value="step.text"
    @change="patch(step.id, { text: asText($event) }, 'text')"
  />
  <Select
    searchable
    label="Model"
    :hint="aboutModel"
    :options="models"
    :other="byId"
    :model-value="step.model ?? ''"
    @update:model-value="patch(step.id, { model: $event || undefined })"
  />
  <Disclosure v-model:open="isMoreOpen" label="More options" heading>
    <div class="flex flex-col gap-4 pt-2">
      <ValueField
        name="system"
        :schema="{
          'type': 'string',
          'title': 'Instructions',
          'description': 'Who the model is and how it should answer',
          'x-control': 'textarea',
        }"
        :value="step.system"
        @change="patch(step.id, { system: asText($event) || undefined }, 'system')"
      />
      <SchemaForm
        :schema="LIMITS"
        :model-value="{ temperature: step.temperature, maxTokens: step.maxTokens }"
        @update:model-value="limit"
      />
    </div>
  </Disclosure>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ModelStep } from '@apackdev/sdk/define';
import { availableModels, parseModelId, providerLabels, type ModelCatalogEntry } from '@apackdev/sdk/utils/pure';
import SchemaForm from '@apackdev/ui/components/SchemaForm';
import Disclosure from '@apackdev/ui/design/Disclosure';
import Select, { type SelectItems, type SelectOption } from '@apackdev/ui/design/Select';
import { DEFAULT_MODEL, scriptOf } from '../../model/catalog.ts';
import { asText } from '../../model/values.ts';
import { useEditor } from '../editor/use-editor.ts';
import ParamFields from './ParamFields.vue';
import ScriptChoice from './ScriptChoice.vue';
import ValueField from './ValueField.vue';

/** What a model is asked, which one, and how it answers */
const props = defineProps<{ step: ModelStep }>();

const { catalog, patch } = useEditor();

const nameOf = (id: string) => availableModels.find((model) => model.id === id)?.name ?? id;
const about = ({ description, contextWindow, costPer1kInput, costPer1kOutput }: ModelCatalogEntry) =>
  [
    description,
    contextWindow && `${contextWindow >= 1e6 ? `${contextWindow / 1e6}M` : `${Math.round(contextWindow / 1000)}K`} tokens of context`,
    costPer1kInput !== undefined
      && costPer1kOutput !== undefined
      && `$${costPer1kInput * 1000} in and $${costPer1kOutput * 1000} out per million tokens`,
  ]
    .filter(Boolean)
    .join(' · ');
const aboutModel = computed(() => {
  const known = availableModels.find(({ id }) => id === (props.step.model ?? DEFAULT_MODEL));
  return known && about(known);
});

/** A model that the app doesn't list, by its id */
const byId = (words: string): SelectOption<string> | undefined => {
  const known = parseModelId(words);
  return known && { value: words, label: known.model, description: providerLabels[known.provider] };
};
const models = computed((): SelectItems<string> => {
  const { model } = props.step;
  const isListed = model === undefined || availableModels.some(({ id }) => id === model);
  return [
    { value: '', label: `Default: ${nameOf(DEFAULT_MODEL)}` },
    ...(isListed ? [] : [byId(model) ?? { value: model, label: model }]),
    ...[...Map.groupBy(availableModels, ({ id }) => parseModelId(id)!.provider)].flatMap(([provider, listed]) => [
      { heading: providerLabels[provider] },
      ...listed.map((entry) => ({ value: entry.id, label: entry.name, description: about(entry) })),
    ]),
  ];
});

const LIMITS = {
  type: 'object',
  properties: {
    temperature: {
      type: 'number',
      title: 'Temperature',
      description: 'How much the answers may vary, from 0 to 2. Not every model supports it',
      minimum: 0,
      maximum: 2,
    },
    maxTokens: { type: 'integer', title: 'Maximum answer length', description: 'In tokens, each about four characters', minimum: 1 },
  },
};
/** Open where something is said in it already, and from then on as the person leaves it */
const isMoreOpen = ref([props.step.system, props.step.temperature, props.step.maxTokens].some((said) => said !== undefined));
const limit = ({ temperature, maxTokens }: Pick<ModelStep, 'temperature' | 'maxTokens'>) =>
  patch(props.step.id, { temperature, maxTokens }, 'limits');
</script>
