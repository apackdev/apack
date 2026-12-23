<template>
  <div class="question-input space-y-3">
    <!-- Response Display (when disabled/responded) -->
    <div v-if="disabled && response" class="space-y-2">
      <div class="flex items-center gap-2 text-sm text-neutral-400 mb-2">
        <Check class="w-4 h-4 text-green-500" />
        <span>Answered</span>
      </div>
      <div class="px-3 py-2 bg-primary-600/15 rounded-lg border border-primary-600/30">
        <span class="text-sm text-primary-400">{{ responseDisplay }}</span>
      </div>
    </div>

    <!-- Input Controls -->
    <template v-else>
      <!-- Step indicator (multi-question) -->
      <div v-if="isWizard" class="flex items-center gap-2 mb-1">
        <div
          v-for="(_, i) in questions"
          :key="i"
          :class="[
            'w-2 h-2 rounded-full transition-all',
            i < currentStep ? 'bg-primary-500' : i === currentStep ? 'bg-primary-400 ring-2 ring-primary-400/40' : 'bg-neutral-600',
          ]"
        />
        <span class="text-xs text-neutral-500 ml-1">{{ currentStep + 1 }} / {{ questions.length }}</span>
      </div>

      <!-- Current question text. A question on its own has its header as the message's text -->
      <div class="text-sm text-neutral-300 mb-2">
        <span v-if="isWizard && currentQ.header" class="block text-xs font-medium text-neutral-400">{{ currentQ.header }}</span>
        {{ currentQ.question }}
      </div>

      <!-- Choices for current question -->
      <div role="group" :aria-label="[isWizard && currentQ.header, currentQ.question].filter(Boolean).join(': ')" class="space-y-2">
        <button
          v-for="choice in currentQ.options"
          :key="choice.id"
          type="button"
          :disabled="disabled"
          :aria-pressed="isSelected(choice.id)"
          @click="toggleChoice(choice.id)"
          :class="[
            'block w-full text-left px-4 py-3 rounded-lg border transition-all duration-200',
            disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
            isSelected(choice.id)
              ? 'bg-primary-600/20 border-primary-600 ring-2 ring-primary-600/50'
              : 'bg-neutral-700/50 border-neutral-600 hover:border-neutral-500',
          ]"
        >
          <span class="flex items-start gap-3">
            <span
              :class="[
                'flex-shrink-0 w-5 h-5 rounded transition-all',
                currentQ.multiSelect ? 'rounded-md' : 'rounded-full',
                isSelected(choice.id) ? 'bg-primary-600 border-2 border-primary-600' : 'bg-neutral-600 border-2 border-neutral-500',
              ]"
            >
              <span v-if="isSelected(choice.id)" class="w-full h-full flex items-center justify-center">
                <Check class="w-3 h-3 text-white" />
              </span>
            </span>
            <span class="flex-1 min-w-0">
              <span class="block text-sm font-medium text-neutral-200">{{ choice.label }}</span>
              <span v-if="choice.description" class="block text-xs text-neutral-400 mt-1">{{ choice.description }}</span>
            </span>
          </span>
        </button>
      </div>

      <!-- Custom input -->
      <div v-if="currentQ.allowCustom !== false" class="space-y-2">
        <div class="text-xs text-neutral-400">
          {{ currentQ.options.length > 0 ? 'Add your own words to a choice, or answer in them alone:' : 'Answer in your own words:' }}
        </div>
        <textarea
          v-model="draft.custom"
          rows="1"
          :disabled="disabled"
          placeholder="Type your response..."
          aria-label="Custom response"
          class="w-full px-3 py-2 border rounded-lg text-sm placeholder-neutral-500 focus:outline-none focus:ring-2 focus:ring-primary-600 focus:border-transparent bg-neutral-700 border-neutral-600 text-neutral-200 resize-none max-h-32 overflow-y-auto"
          @keydown="onCustomKeydown"
          @input="autoResize"
        />
      </div>

      <!-- Navigation buttons -->
      <div class="flex items-center gap-2">
        <button
          v-if="isWizard && currentStep > 0"
          @click="currentStep--"
          :disabled="disabled"
          :class="[
            'px-3 py-1.5 text-sm rounded-md transition-colors',
            disabled
              ? 'bg-neutral-700/50 text-neutral-500 cursor-not-allowed opacity-50'
              : 'bg-neutral-700 hover:bg-neutral-600 text-neutral-300',
          ]"
          >Back</button
        >
        <div class="flex-1" />
        <button
          @click="$emit('cancel')"
          :disabled="disabled"
          :class="[
            'px-3 py-1.5 text-sm rounded-md transition-colors',
            disabled
              ? 'bg-neutral-700/50 text-neutral-500 cursor-not-allowed opacity-50'
              : 'bg-neutral-700 hover:bg-neutral-600 text-neutral-300',
          ]"
          >Cancel</button
        >
        <button
          :disabled="!canSubmit || disabled"
          @click="handleNext"
          :class="[
            'px-3 py-1.5 text-sm rounded-md transition-colors',
            canSubmit && !disabled
              ? 'bg-primary-600 hover:bg-primary-500 text-white'
              : 'bg-neutral-700 text-neutral-500 cursor-not-allowed',
          ]"
          >{{ isLastStep ? 'Submit' : 'Next' }}</button
        >
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';
import { Check } from 'lucide-vue-next';
import type { BlockQuestion, BlockResponse, QuestionAnswer } from '#features/threads/be/types.ts';

const props = defineProps<{
  questions: BlockQuestion[];
  disabled?: boolean;
  response?: BlockResponse | null;
}>();

const emit = defineEmits<{
  (e: 'submit', value: { answers: Record<string, QuestionAnswer> }): void;
  (e: 'cancel'): void;
}>();

const isWizard = computed(() => props.questions.length > 1);
const currentStep = ref(0);
/** What is chosen and written for each question, which stays as the user goes back and forth between them */
const drafts = ref(props.questions.map(() => ({ selected: [] as string[], custom: '' })));

const currentQ = computed(() => props.questions[currentStep.value]!);
const draft = computed(() => drafts.value[currentStep.value]!);
const isLastStep = computed(() => currentStep.value >= props.questions.length - 1);

const wordsIn = (step: number) => drafts.value[step]!.custom.trim();
const answerTo = (step: number): QuestionAnswer => {
  const words = wordsIn(step);
  return { selected: [...drafts.value[step]!.selected], ...(words && { words }) };
};
const canSubmit = computed(() => draft.value.selected.length > 0 || wordsIn(currentStep.value).length > 0);

const responseDisplay = computed(() => {
  const { response } = props;
  if (!response || typeof response !== 'object') return '';
  if ('cancelled' in response) return 'Skipped';
  if (!('answers' in response)) return '';
  return props.questions
    .flatMap(({ id, options }) => {
      const { selected, words } = response.answers[id] ?? { selected: [] };
      return [...selected.map((chosen) => options.find((option) => option.id === chosen)?.label ?? chosen), ...(words ? [words] : [])];
    })
    .join(', ');
});

function isSelected(id: string) {
  return draft.value.selected.includes(id);
}

function toggleChoice(id: string) {
  const { selected } = draft.value;
  if (isSelected(id)) {
    draft.value.selected = selected.filter((chosen) => chosen !== id);
    return;
  }
  draft.value.selected = currentQ.value.multiSelect ? [...selected, id] : [id];
  // An option is the whole answer to a question on its own that takes one, unless it goes with words already written
  if (!currentQ.value.multiSelect && !isWizard.value && !wordsIn(0)) handleNext();
}

function handleNext() {
  if (!canSubmit.value) return;
  if (!isLastStep.value) currentStep.value++;
  else emit('submit', { answers: Object.fromEntries(props.questions.map(({ id }, step) => [id, answerTo(step)])) });
}

function onCustomKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    if (!props.disabled) handleNext();
  }
}

function autoResize(e: Event) {
  const el = e.target as HTMLTextAreaElement;
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}
</script>
