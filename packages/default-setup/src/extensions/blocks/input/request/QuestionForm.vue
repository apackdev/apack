<template>
  <form ref="form" class="space-y-4" @submit.prevent="submit">
    <QuestionFields
      v-for="question in request.questions"
      :key="question.id"
      v-model:selected="drafts[question.id]!.selected"
      v-model:words="drafts[question.id]!.words"
      :question="question"
      :is-alone="isAlone"
      :disabled="sending !== undefined"
      @chosen="answerIfAlone(question)"
      @entered="goOn"
    />
    <div class="flex flex-wrap items-center gap-2">
      <Button
        type="submit"
        variant="solid"
        tone="accent"
        :loading="typeof sending === 'object'"
        :disabled="sending === 'nothing' || answered.length === 0"
        >Answer</Button
      >
      <DeclineButton :sending="sending" @click="$emit('decline')" />
      <span v-if="!isAlone" class="text-xs text-fg-subtle">{{ answered.length }} of {{ request.questions.length }} answered</span>
    </div>
  </form>
</template>

<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { useSurfaceDraft } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import { ref as featureRef } from '#generated/ref.ts';
import type { QuestionRequest, RequestAnswer } from '#features/agents/be/types.ts';
import type { BlockQuestion, QuestionAnswer } from '#features/threads/be/types.ts';
import type { Sending } from './answering.ts';
import DeclineButton from './DeclineButton.vue';
import { focusFirst } from './focus.ts';
import QuestionFields from './QuestionFields.vue';

/** One question or several, which are all answered in one go */
const { request, blockId, sending } = defineProps<{ request: QuestionRequest; blockId: string; sending?: Sending }>();
const emit = defineEmits<{ answer: [answer: Extract<RequestAnswer, { kind: 'question' }>]; decline: [] }>();

const form = useTemplateRef<HTMLFormElement>('form');
const isAlone = computed(() => request.questions.length === 1);

/** What is chosen and written so far for each question */
const drafts = useSurfaceDraft<Record<string, { selected: string[]; words: string }>>(
  featureRef('threads'),
  `request:${blockId}:answers`,
  Object.fromEntries(request.questions.map(({ id }) => [id, { selected: [], words: '' }])),
);

const isAnswered = ({ id }: BlockQuestion) => drafts.value[id]!.selected.length > 0 || drafts.value[id]!.words.trim() !== '';
const answered = computed(() => request.questions.filter(isAnswered));

function submit() {
  if (sending || answered.value.length === 0) return;
  const answers: Record<string, QuestionAnswer> = {};
  for (const { id } of answered.value) {
    const { selected, words } = drafts.value[id]!;
    answers[id] = { selected: [...selected], ...(words.trim() && { words: words.trim() }) };
  }
  emit('answer', { kind: 'question', answers });
}

/** One option is the whole answer to a question on its own that takes one, unless words were written to go with it */
function answerIfAlone({ id, multiSelect }: BlockQuestion) {
  if (isAlone.value && !multiSelect && !drafts.value[id]!.words.trim()) submit();
}

/** On to the first question without an answer, or off with them all */
function goOn() {
  const next = request.questions.findIndex((question) => !isAnswered(question));
  if (next === -1) submit();
  else focusFirst(form.value!.children[next] as HTMLElement);
}
</script>
