<template>
  <GivenAnswer v-if="disabled && response" :response="response" :name-of="nameOf" :lead="displayText" />
  <div v-else class="w-[480px] max-w-full space-y-2">
    <OptionList
      label="Choices"
      :options="choices"
      :selected="selected"
      :multiple="multiSelect"
      :compact="compact"
      :disabled="disabled"
      @choose="choose"
    />
    <TextArea
      v-if="allowCustom"
      :model-value="words"
      label="Your own answer"
      hide-label
      :rows="1"
      placeholder="Or type your own answer"
      :disabled="disabled"
      @update:model-value="write"
      @keydown.enter.exact="onEnter"
    />
    <div v-if="multiSelect || allowCustom || skipOption" class="flex flex-wrap gap-2">
      <Button v-if="multiSelect || allowCustom" variant="solid" tone="accent" :disabled="disabled || !answer" @click="submit"
        >Submit</Button
      >
      <Button v-if="skipOption" variant="ghost" :disabled="disabled" @click="$emit('submit', skipOption.id)">{{ skipOption.label }}</Button>
      <Button v-else-if="multiSelect" variant="ghost" :disabled="disabled" @click="$emit('cancel')">Cancel</Button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import Button from '@apackdev/ui/design/Button';
import TextArea from '@apackdev/ui/design/TextArea';
import type { BlockResponse } from '#features/threads/be/types.ts';
import { useBlockDraft } from './parts/block-draft.ts';
import GivenAnswer from './parts/GivenAnswer.vue';
import OptionList from './parts/OptionList.vue';

interface Choice {
  id: string;
  label: string;
  description?: string;
}

/** Asks for one of several, which answers at once, or for as many as the person likes. Words of their own do in place of either */
const { blockId, choices, multiSelect, skipOption, modelValue } = defineProps<{
  blockId: string;
  choices: Choice[];
  multiSelect?: boolean;
  /** Whether the person may answer in their own words */
  allowCustom?: boolean;
  /** For many of them: each on one line, in a list that scrolls */
  compact?: boolean;
  /** Passes over the question. Its id is the answer then */
  skipOption?: { id: string; label: string };
  /** What is chosen to begin with, by its id */
  modelValue?: string | string[];
  /** What was asked for, once it is answered */
  displayText?: string;
  disabled?: boolean;
  response?: BlockResponse | null;
}>();
const emit = defineEmits<{ submit: [answer: string | string[]]; cancel: [] }>();

const selected = useBlockDraft(blockId, 'selected', [modelValue ?? []].flat());
const words = useBlockDraft(blockId, 'words', '');

/** The words alone, or what is chosen alone: what is seen is what is sent */
const answer = computed(() => words.value.trim() || (multiSelect && selected.value.length > 0 ? selected.value : undefined));

function choose(id: string) {
  words.value = '';
  if (!multiSelect) emit('submit', id);
  else selected.value = selected.value.includes(id) ? selected.value.filter((chosen) => chosen !== id) : [...selected.value, id];
}

function write(text: string) {
  words.value = text;
  if (text.trim()) selected.value = [];
}

function submit() {
  if (answer.value) emit('submit', answer.value);
}

function onEnter(event: KeyboardEvent) {
  // Enter may be choosing among what an input method offers
  if (event.isComposing) return;
  event.preventDefault();
  submit();
}

const nameOf = (id: string) => [...choices, ...(skipOption ? [skipOption] : [])].find((choice) => choice.id === id)?.label ?? id;
</script>
