<template>
  <div class="space-y-6">
    <!-- Section-based Indexing with Segment Rules -->
    <div class="relative">
      <!-- Toggle absolutely positioned at the top right -->
      <div class="absolute top-0 right-0 flex items-center gap-3">
        <span :id="`${formId}-enable`" class="text-xs text-neutral-500"> Enable section-based indexing </span>
        <ToggleSwitch :label-id="`${formId}-enable`" v-model="localData.enableSectionIndexing" @update:modelValue="updateValue" />
      </div>

      <!-- Collapsible section -->
      <CollapsibleSection
        label="SEGMENT RULES"
        :defaultOpen="true"
        buttonClass="hover:text-neutral-300 transition-colors"
        v-if="localData.enableSectionIndexing"
      >
        <div class="space-y-3">
          <!-- Rules List -->
          <div class="space-y-2">
            <div
              v-for="rule in localData.segmentRules"
              :key="rule.id"
              class="flex flex-wrap items-start gap-3 p-3 bg-neutral-800/30 border border-neutral-700/50 rounded-lg"
            >
              <!-- Content Type -->
              <div class="flex flex-col gap-1">
                <label :for="`${formId}-${rule.id}-type`" class="text-xs text-neutral-500">Type</label>
                <select
                  :id="`${formId}-${rule.id}-type`"
                  v-model="rule.type"
                  @change="updateValue"
                  class="w-32 px-2 py-1 bg-neutral-800/50 border border-neutral-700/50 rounded-md text-sm text-neutral-100 focus:border-neutral-600"
                >
                  <option value="text">Text Block</option>
                  <option value="markdown">Markdown</option>
                  <option value="list">List</option>
                  <option value="field">Field</option>
                </select>
              </div>

              <!-- Occurrence -->
              <div class="flex flex-col gap-1">
                <label :for="`${formId}-${rule.id}-occurrence`" class="text-xs text-neutral-500">Occurrence</label>
                <OccurrenceInput :input-id="`${formId}-${rule.id}-occurrence`" v-model="rule.occurrence" @update:modelValue="updateValue" />
              </div>

              <!-- Field Key (only for field type) -->
              <div v-if="rule.type === 'field'" class="flex flex-col gap-1">
                <label :for="`${formId}-${rule.id}-key`" class="text-xs text-neutral-500">Key</label>
                <input
                  :id="`${formId}-${rule.id}-key`"
                  v-model="rule.key"
                  type="text"
                  placeholder="e.g., action"
                  class="w-32 px-2 py-1 bg-neutral-800/50 border border-neutral-700/50 rounded-md text-sm text-neutral-100 outline-none focus:border-neutral-600 placeholder-neutral-600"
                  @input="updateValue"
                />
              </div>

              <!-- Index Mode (for list and field types) -->
              <div v-if="rule.type === 'list' || rule.type === 'field'" class="flex flex-col gap-1">
                <label :for="`${formId}-${rule.id}-items`" class="text-xs text-neutral-500">Items</label>
                <select
                  :id="`${formId}-${rule.id}-items`"
                  v-model="rule.indexMode"
                  @change="updateValue"
                  class="w-28 px-2 py-1 bg-neutral-800/50 border border-neutral-700/50 rounded-md text-sm text-neutral-100 focus:border-neutral-600"
                >
                  <option value="combined">together</option>
                  <option value="separate">individual</option>
                </select>
              </div>

              <!-- Remove Button -->
              <button
                type="button"
                @click="removeRule(rule.id)"
                class="ml-auto self-center p-1 text-neutral-500 hover:text-red-400 hover:bg-red-400/10 rounded transition-colors"
                title="Remove rule"
              >
                <X class="w-4 h-4" />
              </button>
            </div>
          </div>

          <!-- Add Rule Button -->
          <button
            type="button"
            @click="addRule"
            class="flex items-center gap-2 px-4 py-2 text-sm text-neutral-400 bg-neutral-800/20 border border-dashed border-neutral-700/50 rounded-lg hover:border-neutral-600 hover:text-neutral-300 hover:bg-neutral-800/30 transition-colors"
          >
            <Plus class="w-4 h-4" />
            <span>Add Rule</span>
          </button>
        </div>
      </CollapsibleSection>
      <div v-else class="flex items-center gap-2 text-xs font-medium text-neutral-400 opacity-50 cursor-not-allowed">
        <ChevronRight class="w-4 h-4" />
        SEGMENT RULES
      </div>
    </div>

    <!-- Construct Document Section -->
    <div v-if="localData.enableSectionIndexing" class="pt-6 border-t border-neutral-800">
      <CollapsibleSection label="DOCUMENT TEMPLATE" :defaultOpen="true" buttonClass="mb-4 hover:text-neutral-300 transition-colors">
        <!-- Template Input -->
        <div class="space-y-3">
          <div class="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
            <span>Available variables:</span>
            <button
              v-for="i in Math.max(1, localData.segmentRules.length)"
              :key="i"
              type="button"
              @click="copyVariable(getSegmentVariable(i))"
              class="px-2 py-1 bg-neutral-800/30 border border-neutral-700/50 rounded text-neutral-400 font-mono hover:bg-neutral-800/50 hover:border-neutral-600 transition-colors cursor-pointer"
              title="Click to copy"
            >
              {{ getSegmentVariable(i) }}
            </button>
          </div>

          <textarea
            v-model="localData.constructTemplate"
            aria-label="Document template"
            placeholder="e.g., {{segment 1}}: {{segment 2}}"
            rows="3"
            class="w-full px-3 pt-2 bg-neutral-800/50 border border-neutral-700/50 rounded-md text-neutral-100 text-sm outline-none focus:border-neutral-600 placeholder-neutral-500 resize-none font-mono"
            @input="updateValue"
          />

          <!-- Preview -->
          <div v-if="localData.constructTemplate">
            <button
              type="button"
              :aria-expanded="showPreview"
              @click="showPreview = !showPreview"
              class="text-xs text-neutral-500 mb-3 hover:text-neutral-400 transition-colors"
            >
              {{ showPreview ? '▼' : '▶' }} Preview
            </button>
            <div v-if="showPreview" class="space-y-2">
              <div
                class="p-3 bg-neutral-800/30 border border-neutral-700/50 rounded-md text-sm text-neutral-300 font-mono whitespace-pre-wrap"
              >
                {{ getTemplatePreview() }}
              </div>
              <p v-if="hasSeparateMode" class="text-xs text-neutral-500">
                Fields marked with _n will create separate index entries for each item
              </p>
            </div>
          </div>
        </div>
      </CollapsibleSection>
    </div>

    <!-- Copy Feedback -->
    <CopyFeedback :show="showCopyFeedback" :message="copyMessage" />
  </div>
</template>

<script setup lang="ts">
import { ref, useId, watch, computed } from 'vue';
import { fillSegments } from '../../../segment-template.ts';
import { X, Plus, ChevronRight } from 'lucide-vue-next';
import ToggleSwitch from './form/ToggleSwitch.vue';
import CollapsibleSection from '@apackdev/ui/design/CollapsibleSection';
import OccurrenceInput from './form/OccurrenceInput.vue';
import CopyFeedback from '@apackdev/ui/design/CopyFeedback';
import type { SearchIndexFormData, SegmentRule } from '../../types/search-index.ts';

const props = defineProps<{
  modelValue: SearchIndexFormData;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: SearchIndexFormData];
}>();

const formId = useId();
const localData = ref<SearchIndexFormData>({ ...props.modelValue });

// Copy feedback state
const showCopyFeedback = ref(false);
const copyMessage = ref('');

// Preview state
const showPreview = ref(false);

// Check if any rules use separate mode
const hasSeparateMode = computed(() =>
  localData.value.segmentRules.some((r) => (r.type === 'list' || r.type === 'field') && r.indexMode === 'separate'),
);

watch(
  () => props.modelValue,
  (newValue) => {
    localData.value = { ...newValue };
  },
  { deep: true },
);

function updateValue() {
  emit('update:modelValue', { ...localData.value });
}

function addRule() {
  const newRule: SegmentRule = {
    id: `rule-${Date.now()}`,
    type: 'text',
    occurrence: 'all',
    indexMode: 'combined',
  };
  localData.value.segmentRules.push(newRule);
  updateValue();
}

function removeRule(id: string) {
  localData.value.segmentRules = localData.value.segmentRules.filter((rule) => rule.id !== id);
  updateValue();
}

function getSegmentVariable(index: number): string {
  return `{{segment ${index}}}`;
}

function getTemplatePreview(): string {
  const placeholders: Record<string, string> = {
    markdown: '[markdown block]',
    text: '[text block]',
    list: '[list item_1, item_2, ...]',
    field: '[field key_1: value_1, key_2: value_2, ...]',
  };

  // The same scan the backend fills indexed text with, so the preview cannot promise a substitution the index
  // does not make. What differs is only what each supplies for a segment: shapes here, document text there
  return fillSegments(
    localData.value.constructTemplate,
    (num) => {
      const rule = localData.value.segmentRules[num - 1];
      if (!rule) return undefined;

      // Handle separate mode for lists and fields
      if (rule.indexMode === 'separate' && (rule.type === 'list' || rule.type === 'field')) {
        if (rule.type === 'field' && rule.key) {
          return `[${rule.key}: value_n]`;
        } else if (rule.type === 'field') {
          return '[field_n: value_n]';
        }
        return '[list item_n]';
      }

      // Combined mode or text type
      if (rule.type === 'field' && rule.key) {
        return `[${rule.key}: value...]`;
      }

      return placeholders[rule.type] || '[segment content...]';
    },
    '[segment content...]',
  );
}

async function copyVariable(variable: string) {
  try {
    await navigator.clipboard.writeText(variable);
    copyMessage.value = `Copied ${variable}`;
    showCopyFeedback.value = false;
    // Reset to trigger animation
    setTimeout(() => {
      showCopyFeedback.value = true;
    }, 10);
  } catch (err) {
    console.error('Failed to copy:', err);
  }
}
</script>
