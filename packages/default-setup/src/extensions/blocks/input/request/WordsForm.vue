<template>
  <form class="space-y-2" @submit.prevent="say">
    <TextArea
      ref="field"
      v-model="words"
      :label="label"
      :hide-label="hideLabel"
      :hint="hint"
      :rows="2"
      :disabled="sending"
      @keydown.enter.exact="sayOnEnter"
      @keydown.esc.prevent="$emit('back')"
    />
    <div class="flex flex-wrap gap-2">
      <Button type="submit" variant="solid" tone="accent" :loading="sending" :disabled="!words.trim()">{{ action }}</Button>
      <Button variant="ghost" :disabled="sending" @click="$emit('back')">Back</Button>
    </div>
  </form>
</template>

<script setup lang="ts">
import { useTemplateRef } from 'vue';
import Button from '@apackdev/ui/design/Button';
import TextArea from '@apackdev/ui/design/TextArea';

/** Takes the person's own words, in the place of the buttons it was opened from */
const { sending } = defineProps<{
  /** What the words are to say */
  label: string;
  /** What is over it says the same already */
  hideLabel?: boolean;
  hint?: string;
  /** What sending them does */
  action: string;
  sending: boolean;
}>();
const words = defineModel<string>({ required: true });
const emit = defineEmits<{ say: [words: string]; back: [] }>();

const field = useTemplateRef<InstanceType<typeof TextArea>>('field');

function say() {
  if (!sending && words.value.trim()) emit('say', words.value.trim());
}

function sayOnEnter(event: KeyboardEvent) {
  // Enter may be choosing among what an input method offers
  if (event.isComposing) return;
  event.preventDefault();
  say();
}

defineExpose({ focus: () => field.value?.focus() });
</script>
