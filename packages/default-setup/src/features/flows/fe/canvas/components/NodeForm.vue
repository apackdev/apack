<template>
  <div v-if="selectedNode">
    <!-- Backdrop overlay -->
    <div role="presentation" class="absolute top-0 left-0 w-full h-full bg-black/30 z-[5]" @click="$emit('close')" />

    <!-- Slide-in form -->
    <div class="absolute top-0 right-0 w-2/5 h-full z-[6] flex">
      <!-- Form content -->
      <div
        ref="formElement"
        role="presentation"
        class="flex-1 bg-neutral-800"
        data-onboarding-id="flow-node-form"
        @keydown="handleFormKeydown"
      >
        <component
          :is="getFormComponent(selectedNode.nodeType)"
          :key="selectedNode.id"
          :node="selectedNode"
          :resources="{ actions, flows, models, prompts }"
          @update-node="handleUpdateNode"
          @reindex-branches="handleReindexBranches"
          @close="$emit('close')"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, nextTick, watch, provide } from 'vue';
import type { NodeEntity } from '../../../../../extensions/steps/nodes.ts';
import { getStepBinding, useStepDeclarations } from '@apackdev/sdk/fe';

import BaseForm from '@apackdev/ui/components/BaseForm';
import NodeTypeMenu from './NodeTypeMenu.vue';
import type { ActionEntity, FlowEntity, PromptEntity } from '@apackdev/sdk';
import type { ModelCatalogEntry } from '@apackdev/sdk/models';

interface Props {
  selectedNode?: NodeEntity | null;
  actions?: ActionEntity[];
  flows?: FlowEntity[];
  models?: readonly ModelCatalogEntry[];
  prompts?: PromptEntity[];
  edges?: { id: string; source: string; target: string; sourceHandle?: string }[];
}

const props = defineProps<Props>();
const declarations = useStepDeclarations();

const emit = defineEmits<{
  'close': [];
  'update-node': [nodeId: NodeEntity['id'], updates: Partial<NodeEntity>];
  'reindex-branches': [nodeId: string, data: { type: 'inserted' | 'removed'; index: number }];
  'create-connected': [nodeType: string, sourceNodeId: string];
}>();

function handleUpdateNode(updates: Partial<NodeEntity>) {
  if (props.selectedNode?.id) {
    emit('update-node', props.selectedNode.id, updates);
  }
}

function handleReindexBranches(data: { type: 'inserted' | 'removed'; index: number }) {
  if (props.selectedNode?.id) {
    emit('reindex-branches', props.selectedNode.id, data);
  }
}

function getFormComponent(nodeType: string) {
  return declarations.value.some((entry) => entry.type === nodeType)
    ? (getStepBinding(nodeType)?.binding.fe?.components?.form ?? BaseForm)
    : BaseForm;
}

// Next step functionality
const showNextStepMenu = ref(false);

const hasOutputConnection = computed(() => {
  if (!props.selectedNode?.id || !props.edges) return false;
  return props.edges.some((edge) => edge.source === props.selectedNode!.id);
});

provide('BaseFormNodeTypeMenu', NodeTypeMenu);

provide('nextStep', {
  show: computed(() => !hasOutputConnection.value),
  showMenu: showNextStepMenu,
  handleCreate: (nodeType: string) => {
    if (!props.selectedNode?.id) return;
    emit('create-connected', nodeType, props.selectedNode.id);
    showNextStepMenu.value = false;
  },
});

const formElement = ref<HTMLElement | null>(null);

// Opened from the keyboard, the form takes the focus, and gives it back to the node it was opened from
let openedFrom: HTMLElement | null = null;

// Watch for selected node changes and reset menu state
watch(
  () => props.selectedNode?.id,
  (id, previousId) => {
    showNextStepMenu.value = false;

    if (id && !previousId) {
      const focused = document.activeElement as HTMLElement | null;
      openedFrom = focused?.matches('.vue-flow__node:focus-visible') ? focused : null;
      if (openedFrom) nextTick(() => formElement.value?.querySelector<HTMLElement>('input, select, textarea, button')?.focus());
    } else if (!id) {
      // The form also closes when its node goes, while the user may be typing somewhere else
      const active = document.activeElement;
      if (active === document.body || formElement.value?.contains(active)) openedFrom?.focus();
      openedFrom = null;
    }
  },
);

// Keys pressed in the form stay in it, since the canvas behind it deletes the selected node on Backspace. Escape
// closes the form, and before that a list a field has open, which hears the key at the window.
function handleFormKeydown(event: KeyboardEvent) {
  const field = event.target as HTMLElement;
  if (event.key === 'Escape' && field.getAttribute('aria-expanded') === 'true') return;

  event.stopPropagation();
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  // Leaving the field saves what it holds, as pressing outside the form does
  field.blur();
  emit('close');
}
</script>
