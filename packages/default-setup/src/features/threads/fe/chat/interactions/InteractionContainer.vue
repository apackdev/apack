<template>
  <div class="space-y-3">
    <component
      :is="component"
      v-for="{ block, component } in shown"
      :key="block.id"
      :ref="(drawn: unknown) => block.type === 'toggles' && keepToggles(drawn)"
      v-bind="propsOf(block)"
      @submit="submit(block.type, $event)"
      @cancel="answer({ cancelled: true })"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue';
import { getBlockBinding, useBlockDeclarations } from '@apackdev/sdk/fe';
import type { IdOf } from '@apackdev/sdk/define';
import { letGoOfBlock } from '#extensions/blocks/input/parts/block-draft.ts';
import { tell } from '#generated/events.ts';
import type { BlockResponse, ShownMessage, StoredBlock } from '../../../be/types.ts';

/** Blocks of a message, drawn by whichever pack brings their type, and the answers of those that ask for one */
const props = defineProps<{
  blocks: readonly StoredBlock[];
  message: ShownMessage;
  threadId: IdOf;
}>();

const declarations = useBlockDeclarations();
/** Those whose pack is here. A pack that comes later says so in its declarations */
const shown = computed(() => {
  void declarations.value;
  return props.blocks.flatMap((block) => {
    const component = getBlockBinding(block.type)?.binding.fe?.component;
    return component ? [{ block, component }] : [];
  });
});

/** The blocks that talk to the agents by themselves, which go by where they stand */
const TALKING = ['request', 'session-list'];

function propsOf({ id, type, props: own }: StoredBlock): Record<string, unknown> {
  if (TALKING.includes(type)) return { ...own, threadId: props.threadId, messageId: props.message.id, blockId: id };
  const isInput = declarations.value.find((entry) => entry.type === type)?.declaration.kind === 'input';
  return isInput ? { ...own, blockId: id, disabled: isAnswered.value, response: responseOf(type) } : own;
}

// ─── What was answered ──────────────────────────────────────────────
const isAnswered = computed(() => !!props.message.responseTimestamp);
watch(isAnswered, () => isAnswered.value && props.blocks.forEach(({ id }) => letGoOfBlock(id)), { immediate: true });

/** The blocks an answer of this shape may be from, the likeliest first, unless it names its own */
function mayHaveAnswered(response: BlockResponse): string[] {
  if (typeof response === 'string') return ['project-select', 'text', 'choice', 'file-picker'];
  if (Array.isArray(response)) return ['choice', 'file-picker'];
  if ('_source' in response && response._source) return [response._source];
  if ('path' in response) return ['file-picker'];
  if ('answers' in response) return ['question'];
  if ('approved' in response) return ['approval'];
  if ('cancelled' in response) return ['text', 'choice', 'question', 'approval'];
  return [];
}

/** The answer of the message, for the block that gave it. How toggles stood is part of what another block answered */
function responseOf(type: string): BlockResponse | null | undefined {
  const { blockResponse } = props.message;
  if (!isAnswered.value || !blockResponse || type === 'toggles') return blockResponse;
  const answered = mayHaveAnswered(blockResponse).find((each) => props.blocks.some((block) => block.type === each));
  return !answered || answered === type ? blockResponse : null;
}

// ─── Answering ──────────────────────────────────────────────────────
/** Where each toggle of a block of them stands, which goes along with the folder or file that is chosen beside it */
let toggles: { values: Record<string, boolean> } | undefined;
function keepToggles(drawn: unknown) {
  toggles = typeof drawn === 'object' && drawn !== null && 'values' in drawn ? (drawn as typeof toggles) : undefined;
}

function submit(type: string, response: BlockResponse) {
  const isPath = typeof response === 'string' || Array.isArray(response);
  const values = { ...toggles?.values };
  answer(isPath && Object.keys(values).length > 0 ? { path: response, toggles: values, _source: type } : response);
}

function answer(response: BlockResponse) {
  tell('threads', { type: 'INTERACTIVE_MSG_RESPONSE', messageId: props.message.id, threadId: props.threadId, response });
}
</script>
