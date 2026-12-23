<template>
  <div class="interaction-container mt-3 space-y-3">
    <template v-for="block in blocks" :key="block.id">
      <component
        v-if="getBlockComponent(block.type)"
        :is="getBlockComponent(block.type)"
        :ref="(el: unknown) => captureRef(block.type, el)"
        v-bind="blockBindings(block)"
        @submit="getSubmitHandler(block.type)($event)"
        @cancel="handleCancel"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import { getBlockBinding, useBlockDeclarations } from '@apackdev/sdk/fe';

import type { BlockResponse, StoredBlock } from '#features/threads/be/types.ts';
import { ref, computed } from 'vue';
import { useState } from '#generated/state-fe.ts';

interface Props {
  blocks: StoredBlock[];
  messageId: string;
  isDisabled?: boolean;
  response?: BlockResponse;
}

const props = withDefaults(defineProps<Props>(), {
  isDisabled: false,
});

const { child } = useState('threads');
const { send: sendChat } = useState(() => child('activeChat'));

// ─── Block component resolution ─────────────────────────────────────
const declarations = useBlockDeclarations();
const getBlockComponent = (type: string) => {
  void declarations.value;
  return getBlockBinding(type)?.binding.fe?.component;
};

const blockBindings = (block: StoredBlock) => {
  const base: Record<string, unknown> = { ...block.props };
  if (declarations.value.find((entry) => entry.type === block.type)?.declaration.kind === 'input') {
    base.blockId = block.id;
    base.disabled = props.isDisabled;
    base.response = responseForBlock(block.type);
  }
  return base;
};

// ─── Toggles ref (cross-block state) ────────────────────────────────
/** What a toggles block exposes: where each of its toggles stands */
interface Toggles {
  values: Record<string, boolean>;
}
const isToggles = (el: unknown): el is Toggles => typeof el === 'object' && el !== null && 'values' in el;

const togglesRef = ref<Toggles | null>(null);
const captureRef = (type: string, el: unknown) => {
  if (type === 'toggles') togglesRef.value = isToggles(el) ? el : null;
};

// ─── Per-block response routing ─────────────────────────────────────
/** The blocks an answer of this shape may be from, the likeliest first, unless it names its own */
const mayHaveAnswered = (response: BlockResponse): string[] => {
  if (typeof response === 'string') return ['project-select', 'text', 'choice', 'file-picker'];
  if (Array.isArray(response)) return ['choice', 'file-picker'];
  if ('_source' in response && response._source) return [response._source];
  if ('path' in response) return ['file-picker'];
  if ('answers' in response) return ['question'];
  if ('approved' in response) return ['approval'];
  if ('cancelled' in response) return ['text', 'choice', 'question', 'approval'];
  return [];
};

const respondedBlockType = computed(() => {
  if (!props.response) return undefined;
  return mayHaveAnswered(props.response).find((type) => props.blocks.some((block) => block.type === type));
});

const responseForBlock = (blockType: string) => {
  if (!props.isDisabled || !props.response) return props.response;
  if (!respondedBlockType.value) return props.response;
  // They are part of what another block was answered with
  if (blockType === 'toggles') return props.response;
  return blockType === respondedBlockType.value ? props.response : null;
};

// ─── Event handlers ─────────────────────────────────────────────────
const handleBlockResponse = (response: BlockResponse) => {
  sendChat({
    type: 'RESPOND_TO_BLOCK_INTERACTION',
    messageId: props.messageId,
    response,
  });
};

const handleSubmitFrom = (blockType: string) => (response: BlockResponse) => {
  const toggles = togglesRef.value?.values;
  const isPath = typeof response === 'string' || Array.isArray(response);
  if (isPath && toggles && Object.keys(toggles).length > 0) {
    handleBlockResponse({ path: response, toggles: { ...toggles }, _source: blockType });
  } else {
    handleBlockResponse(response);
  }
};

const submitHandlerCache = new Map<string, (r: BlockResponse) => void>();
const getSubmitHandler = (type: string) => {
  if (!submitHandlerCache.has(type)) {
    submitHandlerCache.set(type, handleSubmitFrom(type));
  }
  return submitHandlerCache.get(type)!;
};

const handleCancel = () => {
  handleBlockResponse({ cancelled: true });
};
</script>
