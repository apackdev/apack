<template>
  <BaseForm v-if="node" :node="node" @update-node="$emit('update-node', $event)" @close="$emit('close')">
    <div class="space-y-6">
      <!-- Model Selection -->
      <div>
        <label :for="`${formId}-model`" class="block mb-3 text-xs font-semibold tracking-wider uppercase text-neutral-500"> Model </label>
        <ComboboxRoot
          :model-value="selectedModel"
          ignore-filter
          class="relative w-full"
          :open="isModelDropdownOpen"
          @update:open="isModelDropdownOpen = $event"
          @update:model-value="handleModelChange"
        >
          <ComboboxAnchor class="w-full">
            <ComboboxTrigger as-child>
              <div
                class="inline-flex items-center justify-between w-full gap-2 px-3 py-2.5 text-sm leading-none transition-all duration-200 border rounded-md outline-none bg-neutral-800/50 border-neutral-700 text-neutral-200 hover:border-neutral-600 focus-within:border-neutral-600 focus-within:bg-neutral-800/70"
                :data-open="isModelDropdownOpen"
              >
                <ComboboxInput
                  :id="`${formId}-model`"
                  class="flex-1 bg-transparent outline-none placeholder-neutral-500"
                  :placeholder="selectedModel ? '' : 'Select a model...'"
                  :value="selectedModel ? selectedModel.name : modelQuery"
                  @input="modelQuery = ($event.target as HTMLInputElement).value"
                />
                <ChevronDown class="w-4 h-4 text-neutral-400" />
              </div>
            </ComboboxTrigger>
          </ComboboxAnchor>
          <ComboboxPortal>
            <ComboboxContent
              position="popper"
              side="bottom"
              align="start"
              :side-offset="4"
              class="z-10 max-w-[400px] overflow-hidden border rounded-md shadow-xl bg-neutral-800 border-neutral-700"
            >
              <ComboboxViewport class="overflow-y-auto max-h-60">
                <div
                  v-if="filteredModels.length === 0 && modelQuery !== ''"
                  class="relative px-4 py-2 cursor-default select-none text-neutral-400"
                >
                  No models found.
                </div>
                <div v-for="(group, provider) in groupedModels" :key="provider">
                  <div
                    v-if="group?.length"
                    class="sticky top-0 z-10 px-3 py-2 text-xs font-semibold border-b text-neutral-400 bg-neutral-800 border-neutral-700"
                  >
                    {{ providerLabels[provider] }}
                  </div>
                  <ComboboxGroup>
                    <ComboboxItem
                      v-for="model in group"
                      :key="model.id"
                      :value="model"
                      class="relative flex cursor-default select-none items-center px-3 py-2 mx-1 my-0.5 rounded-md text-sm text-neutral-200 data-[highlighted]:bg-neutral-700 data-[highlighted]:text-white"
                    >
                      <ComboboxItemIndicator
                        class="absolute left-2 inline-flex items-center justify-center opacity-0 data-[state=checked]:opacity-100"
                      >
                        <Check class="w-4 h-4 text-blue-500" />
                      </ComboboxItemIndicator>
                      <div class="flex-1 ml-6">
                        <div class="flex items-center justify-between">
                          <span>{{ model.name }}</span>
                          <span v-if="model.contextWindow" class="text-xs text-neutral-500">
                            {{ formatContextWindow(model.contextWindow) }}
                          </span>
                        </div>
                        <p v-if="model.description" class="mt-1 text-xs text-neutral-500">
                          {{ model.description }}
                        </p>
                      </div>
                    </ComboboxItem>
                  </ComboboxGroup>
                </div>
              </ComboboxViewport>
            </ComboboxContent>
          </ComboboxPortal>
        </ComboboxRoot>
        <div v-if="selectedModel" class="flex items-center gap-3 mt-2 text-xs text-neutral-600">
          <span v-if="selectedModel.contextWindow" class="flex items-center gap-1">
            <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h7" />
            </svg>
            {{ formatContextWindow(selectedModel.contextWindow) }}
          </span>
          <span v-if="selectedModel.costPer1kInput && selectedModel.costPer1kOutput" class="flex items-center gap-1">
            <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            ${{ selectedModel.costPer1kInput }}/1k in, ${{ selectedModel.costPer1kOutput }}/1k out
          </span>
        </div>
      </div>

      <!-- Prompt Template Dropdown -->
      <div>
        <label :for="`${formId}-prompt`" class="block mb-3 text-xs font-semibold tracking-wider uppercase text-neutral-500">
          Prompt Template
        </label>
        <ComboboxRoot
          :model-value="selectedPrompt"
          :disabled="noPrompts"
          ignore-filter
          class="relative w-full"
          :open="isPromptDropdownOpen"
          @update:open="isPromptDropdownOpen = $event"
          @update:model-value="handlePromptChange"
        >
          <ComboboxAnchor class="w-full">
            <ComboboxTrigger as-child>
              <div
                class="inline-flex items-center justify-between w-full gap-2 px-3 py-2.5 text-sm leading-none transition-all duration-200 border rounded-md outline-none bg-neutral-800/50 border-neutral-700 text-neutral-200 hover:border-neutral-600 focus-within:border-neutral-600 focus-within:bg-neutral-800/70"
                :class="{ 'opacity-50 cursor-not-allowed': noPrompts }"
                :data-open="isPromptDropdownOpen"
              >
                <ComboboxInput
                  :id="`${formId}-prompt`"
                  class="flex-1 bg-transparent outline-none placeholder-neutral-500"
                  :placeholder="selectedPrompt ? '' : 'Select a prompt template...'"
                  :value="selectedPrompt ? selectedPrompt.label : promptQuery"
                  @input="promptQuery = ($event.target as HTMLInputElement).value"
                />
                <ChevronDown class="w-4 h-4 text-neutral-400" />
              </div>
            </ComboboxTrigger>
          </ComboboxAnchor>
          <ComboboxPortal>
            <ComboboxContent
              position="popper"
              side="bottom"
              align="start"
              :side-offset="4"
              class="z-10 max-w-[400px] overflow-hidden border rounded-md shadow-xl bg-neutral-800 border-neutral-700"
            >
              <ComboboxViewport class="overflow-y-auto max-h-60">
                <div
                  v-if="filteredPrompts.length === 0 && promptQuery !== ''"
                  class="relative px-4 py-2 cursor-default select-none text-neutral-400"
                >
                  No prompts found.
                </div>
                <ComboboxGroup>
                  <ComboboxItem
                    v-for="prompt in filteredPrompts"
                    :key="prompt.id"
                    :value="prompt"
                    class="relative flex cursor-default select-none items-center px-3 py-2 mx-1 my-0.5 rounded-md text-sm text-neutral-200 data-[highlighted]:bg-neutral-700 data-[highlighted]:text-white"
                  >
                    <ComboboxItemIndicator
                      class="absolute left-2 inline-flex items-center justify-center opacity-0 data-[state=checked]:opacity-100"
                    >
                      <Check class="w-4 h-4 text-blue-500" />
                    </ComboboxItemIndicator>
                    <span class="ml-6">{{ prompt.label }}</span>
                  </ComboboxItem>
                </ComboboxGroup>
              </ComboboxViewport>
            </ComboboxContent>
          </ComboboxPortal>
        </ComboboxRoot>
        <p v-if="selectedPrompt?.description" class="mt-2 text-xs text-neutral-600">
          {{ selectedPrompt.description }}
        </p>
      </div>

      <!-- Field Mappings with Optimized Updates -->
      <div v-if="selectedPrompt" class="pt-6 border-t border-neutral-800">
        <h3 class="block mb-3 text-xs font-semibold tracking-wider uppercase text-neutral-500"> Field Mappings </h3>
        <div class="border rounded-md bg-neutral-800/30 border-neutral-700">
          <div v-if="!promptInputKeys.length" class="p-4 text-sm text-neutral-600">
            No input fields required for this prompt template.
          </div>
          <div v-else class="p-4 space-y-4">
            <div v-for="key in promptInputKeys" :key="key" class="flex items-center gap-3">
              <div class="flex-1">
                <label :for="`${formId}-field-${key}`" class="flex items-baseline gap-1 mb-2 text-sm font-medium text-neutral-400">
                  {{ key }}
                  <span v-if="selectedPrompt.inputs[key].required" class="text-xs text-red-500">*</span>
                </label>
                <div class="flex items-center gap-2">
                  <input
                    :id="`${formId}-field-${key}`"
                    :value="getFieldMapping(key)"
                    type="text"
                    :placeholder="`e.g. $.event.data.${key}`"
                    class="w-full px-3 py-2 text-sm border rounded-md bg-neutral-800/50 border-neutral-700 text-neutral-200 placeholder-neutral-500 focus:border-neutral-600 focus:outline-none focus:ring-1 focus:ring-neutral-600"
                    @input="updateFieldMapping(key, ($event.target as HTMLInputElement).value)"
                  />
                  <input
                    :value="getFieldDefault(key)"
                    type="text"
                    placeholder="fallback"
                    :aria-label="`Fallback for ${key}`"
                    title="Used when the source resolves to nothing. Leave empty for no fallback."
                    class="w-1/4 px-3 py-2 text-sm border rounded-md bg-neutral-800/50 border-neutral-700 text-neutral-200 placeholder-neutral-500 focus:border-neutral-600 focus:outline-none focus:ring-1 focus:ring-neutral-600"
                    @input="updateFieldDefault(key, ($event.target as HTMLInputElement).value)"
                  />
                </div>
                <p v-if="selectedPrompt.inputs[key].description" class="mt-1.5 text-xs text-neutral-600">
                  {{ selectedPrompt.inputs[key].description }}
                </p>
              </div>
            </div>
          </div>
          <TipSection />
        </div>
      </div>
    </div>
  </BaseForm>
</template>

<script setup lang="ts">
import { ref, computed, useId } from 'vue';
import { Check, ChevronDown } from 'lucide-vue-next';
import {
  ComboboxAnchor,
  ComboboxContent,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxPortal,
  ComboboxRoot,
  ComboboxTrigger,
  ComboboxViewport,
  useFilter,
} from 'reka-ui';
import BaseForm from '@apackdev/ui/components/BaseForm';
import TipSection from '@apackdev/ui/components/TipSection';
import { withDefault, writtenDefault } from '../create/field-default.ts';
import type { NodeEntity } from '#generated/types.ts';
import type { FormResources } from '../form-props.ts';
import type { LLMNode } from './types.ts';
import { parseModelId, providerLabels, type ModelCatalogEntry, type ModelId, type ProviderName } from '@apackdev/sdk/models';
import type { PromptEntity } from '@apackdev/sdk';

const props = defineProps<{
  node: NodeEntity;
  resources?: FormResources;
}>();

const emit = defineEmits<{
  'update-node': [updates: Partial<LLMNode>];
  'close': [];
}>();

const formId = useId();

const nodeData = computed(() => props.node as LLMNode);

// UI state
const promptQuery = ref('');
const isPromptDropdownOpen = ref(false);
const modelQuery = ref('');
const isModelDropdownOpen = ref(false);

const { startsWith } = useFilter({ sensitivity: 'base' });

// Get selected model and prompt
const selectedModel = computed((): ModelCatalogEntry | null => {
  const id = nodeData.value.model;
  if (!id) return null;
  const parts = parseModelId(id);
  // A valid id the catalog doesn't list (set in a flow's source) still shows, by its model name
  return (
    props.resources?.models?.find((m: ModelCatalogEntry) => m.id === id)
    ?? (parts ? { id: id as ModelId, name: `${parts.model} (${providerLabels[parts.provider]})` } : null)
  );
});

const selectedPrompt = computed(() => {
  if (!nodeData.value.promptTemplateId || !props.resources?.prompts) return null;
  return props.resources.prompts.find((p: PromptEntity) => p.id === nodeData.value.promptTemplateId) || null;
});

// Field mappings
const fieldMappings = computed(() => nodeData.value.fieldMappings ?? []);

const noPrompts = computed(() => !props.resources?.prompts?.length);

// Computed filtered lists
const filteredPrompts = computed(() => {
  if (!props.resources?.prompts) return [];
  if (promptQuery.value === '') return props.resources.prompts;
  return props.resources.prompts.filter((prompt: PromptEntity) => startsWith(prompt.label, promptQuery.value));
});

const filteredModels = computed(() => {
  if (!props.resources?.models) return [];
  if (modelQuery.value === '') return props.resources.models;
  return props.resources.models.filter(
    (model: ModelCatalogEntry) =>
      startsWith(model.name, modelQuery.value) || startsWith(providerLabels[parseModelId(model.id)!.provider], modelQuery.value),
  );
});

// Group models by provider
const groupedModels = computed(() => {
  const groups: Partial<Record<ProviderName, ModelCatalogEntry[]>> = {};
  filteredModels.value.forEach((model: ModelCatalogEntry) => {
    (groups[parseModelId(model.id)!.provider] ??= []).push(model);
  });
  return groups;
});

// Prompt input keys
const promptInputKeys = computed(() => (selectedPrompt.value?.inputs ? Object.keys(selectedPrompt.value.inputs) : []));

// Helper functions
const formatContextWindow = (tokens: number) => {
  if (tokens >= 1000000) {
    return `${(tokens / 1000000).toFixed(1)}M tokens`;
  } else if (tokens >= 1000) {
    return `${(tokens / 1000).toFixed(0)}K tokens`;
  }
  return `${tokens} tokens`;
};

// Field mapping helpers
const getFieldMapping = (target: string): string => {
  const mapping = fieldMappings.value.find((m) => m.target === target);
  return mapping?.source || '';
};

const updateFieldMapping = (target: string, source: string) => {
  const existing = fieldMappings.value.find((m) => m.target === target);
  const currentMappings = fieldMappings.value.filter((m) => m.target !== target);

  // The fallback survives an edit to the source: they are two boxes for one mapping, and rebuilding the row
  // from the source alone dropped whatever was typed in the other
  if (source.trim()) currentMappings.push({ ...existing, target, source });

  emit('update-node', { fieldMappings: currentMappings });
};

const getFieldDefault = (target: string): string => writtenDefault(fieldMappings.value.find((m) => m.target === target)?.default);

/** A fallback with no source maps nothing, so the row is dropped rather than stored without one */
const updateFieldDefault = (target: string, typed: string) => {
  const existing = fieldMappings.value.find((m) => m.target === target);
  if (!existing) return;
  emit('update-node', {
    fieldMappings: fieldMappings.value.map((m) => (m.target === target ? withDefault(m, typed) : m)),
  });
};

// Update handlers
const handlePromptChange = (prompt: PromptEntity | null) => {
  promptQuery.value = '';
  isPromptDropdownOpen.value = false;

  if (prompt) {
    // Create default mappings for new prompt
    const newMappings = prompt.inputs ? Object.keys(prompt.inputs).map((key) => ({ target: key, source: `$.event.data.${key}` })) : [];

    emit('update-node', {
      promptTemplateId: prompt.id,
      fieldMappings: newMappings,
    });
  } else {
    emit('update-node', {
      promptTemplateId: undefined,
      fieldMappings: [],
    });
  }
};

const handleModelChange = (model: ModelCatalogEntry | null) => {
  modelQuery.value = '';
  isModelDropdownOpen.value = false;
  emit('update-node', { model: model?.id || undefined });
};
</script>
