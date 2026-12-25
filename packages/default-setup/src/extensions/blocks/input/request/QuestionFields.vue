<template>
  <div class="space-y-2">
    <p v-if="!isSaid" class="text-sm text-fg">
      <span v-if="question.header" class="block text-xs text-fg-subtle">{{ question.header }}</span>
      {{ question.question }}
    </p>
    <OptionList
      v-if="question.options.length > 0"
      :label="name"
      :options="question.options"
      :selected="selected"
      :multiple="question.multiSelect"
      :disabled="disabled"
      @choose="choose"
    />
    <TextArea
      v-if="question.allowCustom !== false"
      v-model="words"
      :label="isSaid ? 'Your own answer' : `Your own answer: ${name}`"
      hide-label
      :rows="1"
      :placeholder="question.options.length > 0 ? 'Type your own answer, or add a note to your choice' : 'Type your answer'"
      :disabled="disabled"
      @keydown.enter.exact="onEnter"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import TextArea from '@apackdev/ui/design/TextArea';
import type { BlockQuestion } from '#features/threads/be/types.ts';
import OptionList from '../parts/OptionList.vue';

/** A question with what may be chosen, one or several, and room for the person's own words where it takes them */
const { question, isSaid } = defineProps<{
  question: BlockQuestion;
  /** The message above asks it already */
  isSaid?: boolean;
  disabled?: boolean;
}>();
const selected = defineModel<string[]>('selected', { required: true });
const words = defineModel<string>('words', { required: true });
const emit = defineEmits<{ /** An option was chosen, and not taken back */ chosen: []; /** Enter, in the words */ entered: [] }>();

/** Two may ask the same, each of something else */
const name = computed(() => (isSaid || !question.header ? question.question : `${question.header}: ${question.question}`));

function choose(id: string) {
  if (selected.value.includes(id)) {
    selected.value = selected.value.filter((chosen) => chosen !== id);
    return;
  }
  selected.value = question.multiSelect ? [...selected.value, id] : [id];
  emit('chosen');
}

function onEnter(event: KeyboardEvent) {
  // Enter may be choosing among what an input method offers
  if (event.isComposing) return;
  event.preventDefault();
  emit('entered');
}
</script>
