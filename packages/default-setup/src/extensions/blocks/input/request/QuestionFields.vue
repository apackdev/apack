<template>
  <div class="space-y-2">
    <!-- A question on its own is the text of the message it comes in -->
    <p v-if="!isAlone" class="text-sm text-fg">
      <span v-if="question.header" class="block text-xs text-fg-subtle">{{ question.header }}</span>
      {{ question.question }}
    </p>
    <div
      v-if="question.options.length > 0"
      :role="question.multiSelect ? 'group' : 'radiogroup'"
      :aria-label="question.question"
      class="overflow-hidden rounded-lg border border-line bg-surface p-1"
    >
      <RowButton
        v-for="(option, index) in question.options"
        :key="option.id"
        :role="question.multiSelect ? 'checkbox' : 'radio'"
        :aria-label="option.label"
        :aria-describedby="option.description && `${id}-${index}`"
        :aria-checked="isChosen(option.id)"
        :tabindex="index === entry ? 0 : -1"
        :disabled="disabled"
        :class="isChosen(option.id) && 'bg-selected'"
        @focus="entry = index"
        @keydown="moveFocus"
        @click="choose(option.id)"
      >
        <template #icon>
          <component
            :is="MARKS[question.multiSelect ? 'several' : 'one'][isChosen(option.id) ? 'chosen' : 'open']"
            :size="16"
            class="shrink-0"
            :class="isChosen(option.id) ? 'text-accent' : 'text-fg-subtle'"
            aria-hidden="true"
          />
        </template>
        <span class="block whitespace-normal text-fg">{{ option.label }}</span>
        <span v-if="option.description" :id="`${id}-${index}`" class="block whitespace-normal text-xs text-fg-muted">{{
          option.description
        }}</span>
      </RowButton>
    </div>
    <TextArea
      v-if="question.allowCustom !== false"
      v-model="words"
      :label="isAlone ? 'In your own words' : `In your own words: ${question.question}`"
      hide-label
      :rows="1"
      :placeholder="question.options.length > 0 ? 'Something else, or a note to what you chose…' : 'Your answer…'"
      :disabled="disabled"
      @keydown.enter.exact="onEnter"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, useId } from 'vue';
import { Circle, CircleDot, Square, SquareCheck } from 'lucide-vue-next';
import RowButton from '@apackdev/ui/design/RowButton';
import TextArea from '@apackdev/ui/design/TextArea';
import type { BlockQuestion } from '#features/threads/be/types.ts';

/** A question with what may be chosen, one or several, and room for the person's own words where it takes them */
const { question } = defineProps<{ question: BlockQuestion; isAlone: boolean; disabled: boolean }>();
const selected = defineModel<string[]>('selected', { required: true });
const words = defineModel<string>('words', { required: true });
const emit = defineEmits<{ /** An option was chosen, and not taken back */ chosen: []; /** Enter, in the words */ entered: [] }>();

const id = useId();
const MARKS = { one: { open: Circle, chosen: CircleDot }, several: { open: Square, chosen: SquareCheck } };

const isChosen = (id: string) => selected.value.includes(id);

/** The options are one stop of the tab key, and the arrows go from one to the next: it stops where they were left */
const entry = ref(
  Math.max(
    0,
    question.options.findIndex(({ id }) => isChosen(id)),
  ),
);

/** The arrows only go there. What is chosen may be sent at once, so that takes a press */
function moveFocus(event: KeyboardEvent) {
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
  if (!step) return;
  event.preventDefault();
  const option = event.currentTarget as HTMLElement;
  const options = [...option.parentElement!.children] as HTMLElement[];
  options.at((options.indexOf(option) + step) % options.length)!.focus();
}

function choose(id: string) {
  if (isChosen(id)) {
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
