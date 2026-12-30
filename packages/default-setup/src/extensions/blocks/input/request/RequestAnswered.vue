<template>
  <p v-if="!answer" class="text-sm text-fg-muted">
    {{ closed ? 'The turn ended without an answer' : 'No longer waiting for an answer' }}
  </p>
  <dl v-else class="space-y-2 text-sm">
    <div v-for="({ asked, said, isNo }, index) in lines" :key="index">
      <dt :class="asked ? 'text-xs text-fg-subtle' : 'sr-only'">{{ asked ?? 'Your answer' }}</dt>
      <dd class="text-fg-muted">
        <GivenAnswer v-if="said !== undefined" :is-no="isNo">{{ said }}</GivenAnswer>
        <template v-else>No answer</template>
      </dd>
    </div>
  </dl>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { AgentRequest, InputField, RequestAnswer } from '#features/agents/be/types.ts';
import type { BlockQuestion, QuestionAnswer } from '#features/threads/be/types.ts';
import GivenAnswer from '../parts/GivenAnswer.vue';

/** What was answered to what an agent asked, or that nothing was */
const { request, answer } = defineProps<{ request: AgentRequest; answer?: RequestAnswer; closed?: boolean }>();

interface Line {
  /** What it answers, where the message above doesn't say so already */
  asked?: string;
  said?: string;
  isNo?: boolean;
}

const DECISIONS = {
  approve: 'Approved',
  'approve-afresh': 'Approved in a new thread',
  revise: 'Changes requested',
  deny: 'Denied',
};

const lines = computed((): Line[] => {
  if (request.kind === 'permission' && answer?.kind === 'permission') {
    const choice = request.choices.find(({ id }) => id === answer.choice);
    return [{ said: choice?.label, isNo: choice?.allows === false }];
  }
  if (answer?.kind === 'plan') {
    const { decision, words } = answer;
    return [{ said: words ? `${DECISIONS[decision]}: ${words}` : DECISIONS[decision], isNo: decision === 'deny' }];
  }
  if (request.kind === 'question' && answer?.kind === 'question') {
    const { questions } = request;
    return questions.map((question) => ({
      ...(questions.length > 1 && { asked: question.question }),
      said: inWords(question, answer.answers[question.id]),
    }));
  }
  if (request.kind === 'input' && answer?.kind === 'input') {
    return request.fields.map((field) => ({ asked: field.label, said: typed(field, answer.values[field.id]) }));
  }
  if (answer?.kind === 'repository') return [{ said: answer.trusted ? 'Trusted' : 'Not trusted', isNo: !answer.trusted }];
  if (answer?.kind === 'folder') return [{ said: answer.worktree ? `${answer.path}, in its own worktree` : answer.path }];
  return [];
});

function inWords({ options }: BlockQuestion, { selected, words }: QuestionAnswer = { selected: [] }): string | undefined {
  const labels = selected.map((id) => options.find((option) => option.id === id)?.label ?? id);
  return [labels.join(', '), words].filter(Boolean).join(' — ') || undefined;
}

function typed({ secret, options }: InputField, value: string | undefined): string | undefined {
  // Whether there was one isn't kept either
  if (secret) return 'Secret (not saved)';
  return options?.find(({ id }) => id === value)?.label ?? value;
}
</script>
