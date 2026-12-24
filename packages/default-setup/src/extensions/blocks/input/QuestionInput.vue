<template>
  <RequestAnswered v-if="disabled && answers" :request="{ kind: 'question', questions }" :answer="{ kind: 'question', answers }" />
  <GivenAnswer v-else-if="disabled && response" :response="response" />
  <form v-else ref="form" class="w-[480px] max-w-full space-y-3" @submit.prevent="goOn">
    <p v-if="!isAlone" class="text-xs text-fg-subtle">Question {{ step + 1 }} of {{ questions.length }}</p>
    <QuestionFields
      :key="question.id"
      v-model:selected="draft.selected"
      v-model:words="draft.words"
      :question="question"
      :disabled="disabled"
      @chosen="answerIfAlone"
      @entered="goOn"
    />
    <div class="flex flex-wrap gap-2">
      <Button type="submit" variant="solid" tone="accent" :disabled="disabled || !isAnswered">{{ isLast ? 'Submit' : 'Next' }}</Button>
      <Button v-if="step > 0" :disabled="disabled" @click="show(step - 1)">Back</Button>
      <Button variant="ghost" :disabled="disabled" @click="$emit('cancel')">Cancel</Button>
    </div>
  </form>
</template>

<script setup lang="ts">
import { computed, nextTick, useTemplateRef } from 'vue';
import Button from '@apackdev/ui/design/Button';
import type { BlockQuestion, BlockResponse, QuestionAnswer } from '#features/threads/be/types.ts';
import { useBlockDraft } from './parts/block-draft.ts';
import GivenAnswer from './parts/GivenAnswer.vue';
import { focusFirst } from './request/focus.ts';
import QuestionFields from './request/QuestionFields.vue';
import RequestAnswered from './request/RequestAnswered.vue';

/** One question, or several of which each needs an answer, one after the other */
const { blockId, questions, response } = defineProps<{
  blockId: string;
  questions: BlockQuestion[];
  disabled?: boolean;
  response?: BlockResponse | null;
}>();
const emit = defineEmits<{ submit: [answer: { answers: Record<string, QuestionAnswer> }]; cancel: [] }>();

const step = useBlockDraft(blockId, 'step', 0);
/** What is chosen and written for each, which stays as the person goes back and forth between them */
const drafts = useBlockDraft(
  blockId,
  'answers',
  questions.map(() => ({ selected: [] as string[], words: '' })),
);
const draft = computed(() => drafts.value[step.value]!);
const isAnswered = computed(() => draft.value.selected.length > 0 || draft.value.words.trim() !== '');

const isAlone = computed(() => questions.length === 1);
const isLast = computed(() => step.value === questions.length - 1);
/** What one on its own is about is the text of the message it comes in */
const question = computed(() => (isAlone.value ? { ...questions[0]!, header: undefined } : questions[step.value]!));

const answers = computed(() => (response && typeof response === 'object' && 'answers' in response ? response.answers : undefined));

/** One option is the whole answer to a question on its own that takes one, unless words were written to go with it */
function answerIfAlone() {
  if (isAlone.value && !question.value.multiSelect && !draft.value.words.trim()) goOn();
}

function goOn() {
  if (!isAnswered.value) return;
  if (!isLast.value) return show(step.value + 1);
  const given = drafts.value.map(({ selected, words }): QuestionAnswer => ({
    selected: [...selected],
    ...(words.trim() && { words: words.trim() }),
  }));
  emit('submit', { answers: Object.fromEntries(questions.map(({ id }, index) => [id, given[index]!])) });
}

const form = useTemplateRef<HTMLFormElement>('form');

async function show(which: number) {
  step.value = which;
  await nextTick();
  focusFirst(form.value!);
}
</script>
