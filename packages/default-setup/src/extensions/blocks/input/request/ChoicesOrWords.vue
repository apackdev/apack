<template>
  <WordsForm
    v-if="isWriting"
    ref="form"
    v-model="words"
    :label="label"
    :action="action"
    :sending="sending"
    @say="$emit('say', $event)"
    @back="write(false)"
  />
  <div v-else class="space-y-2">
    <div class="flex flex-wrap gap-2">
      <slot />
      <Button v-if="opener" ref="openerButton" variant="ghost" :disabled="sending" @click="write(true)">{{ opener }}</Button>
    </div>
    <slot name="notes" />
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref, useTemplateRef } from 'vue';
import { useSurfaceDraft } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import { ref as featureRef } from '#generated/ref.ts';
import WordsForm from './WordsForm.vue';

/** The buttons something is answered with, and one more that takes the person's own words in their place */
const { draft } = defineProps<{
  /** What tells these words from those written for another request */
  draft: string;
  /** What the button says that asks for words. Without it there is none */
  opener?: string;
  /** What the words are to say */
  label: string;
  /** What sending them does */
  action: string;
  sending: boolean;
}>();
defineEmits<{ say: [words: string] }>();
defineSlots<{
  /** The buttons */
  default(): unknown;
  /** What is to be known before one is pressed */
  notes?(): unknown;
}>();

const words = useSurfaceDraft(featureRef('threads'), `request:${draft}`, '');
const isWriting = ref(words.value !== '');
const form = useTemplateRef<InstanceType<typeof WordsForm>>('form');
const openerButton = useTemplateRef<InstanceType<typeof Button>>('openerButton');

async function write(on: boolean) {
  isWriting.value = on;
  await nextTick();
  if (on) form.value?.focus();
  else (openerButton.value?.$el as HTMLElement | undefined)?.focus();
}
</script>
