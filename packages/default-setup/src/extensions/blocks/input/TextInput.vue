<template>
  <GivenAnswer
    v-if="disabled && response"
    :response="response"
    :name-of="isSecret ? () => 'A secret, which is not shown' : undefined"
    :lead="displayText"
  />
  <form v-else class="w-[480px] max-w-full space-y-2" novalidate @submit.prevent="submit">
    <TextArea
      v-if="multiline"
      v-model="words"
      :label="placeholder"
      hide-label
      :rows="rows"
      :placeholder="placeholder"
      :error="wasTried ? problem : undefined"
      :disabled="disabled"
    />
    <TextField
      v-else
      v-model="words"
      :label="placeholder"
      hide-label
      :type="inputType"
      :placeholder="placeholder"
      :error="wasTried ? problem : undefined"
      :disabled="disabled"
    />
    <div v-if="suggestions?.length" role="group" aria-label="Suggestions" class="flex flex-wrap gap-2">
      <Button v-for="text in suggestions" :key="text" size="sm" variant="outline" :disabled="disabled" @click="$emit('submit', text)">{{
        text
      }}</Button>
    </div>
    <div class="flex flex-wrap gap-2">
      <Button type="submit" variant="solid" tone="accent" :disabled="disabled || !words.trim()">Submit</Button>
      <Button v-if="multiline" variant="ghost" :disabled="disabled" @click="$emit('cancel')">Cancel</Button>
    </div>
  </form>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Button from '@apackdev/ui/design/Button';
import TextArea from '@apackdev/ui/design/TextArea';
import TextField from '@apackdev/ui/design/TextField';
import type { BlockResponse } from '#features/threads/be/types.ts';
import { useBlockDraft } from './parts/block-draft.ts';
import GivenAnswer from './parts/GivenAnswer.vue';

/** Asks for a text, on one line or on several, which may be one of those it suggests */
const {
  blockId,
  modelValue = '',
  placeholder = 'Enter text...',
  rows = 3,
  inputType = 'text',
  minLength = 0,
  maxLength = Infinity,
  pattern,
} = defineProps<{
  blockId: string;
  /** What is written to begin with */
  modelValue?: string;
  placeholder?: string;
  multiline?: boolean;
  rows?: number;
  inputType?: 'text' | 'email' | 'url' | 'password';
  minLength?: number;
  maxLength?: number;
  /** A regular expression the text has to match */
  pattern?: string;
  /** Each answers with itself, at once */
  suggestions?: string[];
  /** What was asked for, once it is answered */
  displayText?: string;
  disabled?: boolean;
  response?: BlockResponse | null;
}>();
const emit = defineEmits<{ submit: [text: string]; cancel: [] }>();

const isSecret = computed(() => inputType === 'password');
/** A secret is held by this block alone, and is gone with it */
const words = isSecret.value ? ref(modelValue) : useBlockDraft(blockId, 'words', modelValue);

/** What keeps the text from being sent is said once it was tried, and not while it is written */
const wasTried = ref(false);
watch(words, () => (wasTried.value = false));

const problem = computed(() => {
  const text = words.value.trim();
  if (text.length < minLength) return `Write at least ${minLength} characters`;
  if (text.length > maxLength) return `Write at most ${maxLength} characters`;
  if (pattern && !new RegExp(pattern).test(text)) return "It can't be written like this";
  return undefined;
});

function submit() {
  const text = words.value.trim();
  if (!text) return;
  if (problem.value) wasTried.value = true;
  else emit('submit', text);
}
</script>
