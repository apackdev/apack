<template>
  <p v-if="!answer" class="text-sm text-fg-muted">
    {{ closed ? 'The turn ended without an answer' : 'Nothing waits for an answer any more' }}
  </p>
  <dl v-else class="space-y-2 text-sm">
    <div v-for="({ asked, said, isNo }, index) in lines" :key="index">
      <dt :class="asked ? 'text-xs text-fg-subtle' : 'sr-only'">{{ asked ?? 'Your answer' }}</dt>
      <dd class="flex items-start gap-1.5 text-fg-muted">
        <component
          :is="isNo ? X : Check"
          v-if="said !== undefined"
          :size="14"
          class="mt-0.5 shrink-0"
          :class="isNo ? 'text-danger' : 'text-success'"
          aria-hidden="true"
        />
        <span class="min-w-0 whitespace-pre-wrap break-words">{{ said ?? 'No answer' }}</span>
      </dd>
    </div>
  </dl>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Check, X } from 'lucide-vue-next';
import type { AgentRequest, InputField, RequestAnswer } from '#features/agents/be/types.ts';
import type { BlockQuestion, QuestionAnswer } from '#features/threads/be/types.ts';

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
  'approve-afresh': 'Approved with a fresh start',
  revise: 'Asked for a change',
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
  if (answer?.kind === 'folder') return [{ said: answer.worktree ? `${answer.path}, in a worktree of its own` : answer.path }];
  return [];
});

function inWords({ options }: BlockQuestion, { selected, words }: QuestionAnswer = { selected: [] }): string | undefined {
  const labels = selected.map((id) => options.find((option) => option.id === id)?.label ?? id);
  return [labels.join(', '), words].filter(Boolean).join(' — ') || undefined;
}

function typed({ secret, options }: InputField, value: string | undefined): string | undefined {
  // Whether there was one isn't kept either
  if (secret) return 'A secret, which is not kept';
  return options?.find(({ id }) => id === value)?.label ?? value;
}
</script>
