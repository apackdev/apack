<template>
  <form v-if="isWriting" class="space-y-2" @submit.prevent="say">
    <TextArea
      ref="field"
      v-model="words"
      :label="label"
      :rows="2"
      :disabled="sending"
      @keydown.enter.exact="sayOnEnter"
      @keydown.esc.prevent="write(false)"
    />
    <div class="flex flex-wrap gap-2">
      <Button type="submit" variant="solid" tone="accent" :loading="sending" :disabled="!words.trim()">{{ action }}</Button>
      <Button variant="ghost" :disabled="sending" @click="write(false)">Back</Button>
    </div>
  </form>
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
import TextArea from '@apackdev/ui/design/TextArea';
import { ref as featureRef } from '#generated/ref.ts';

/** The buttons something is answered with, and one more that takes the person's own words in their place */
const { draft, sending } = defineProps<{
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
const emit = defineEmits<{ say: [words: string] }>();
defineSlots<{
  /** The buttons */
  default(): unknown;
  /** What is to be known before one is pressed */
  notes?(): unknown;
}>();

const words = useSurfaceDraft(featureRef('threads'), `request:${draft}`, '');
const isWriting = ref(words.value !== '');
const field = useTemplateRef<InstanceType<typeof TextArea>>('field');
const openerButton = useTemplateRef<InstanceType<typeof Button>>('openerButton');

async function write(on: boolean) {
  isWriting.value = on;
  await nextTick();
  if (on) field.value?.focus();
  else (openerButton.value?.$el as HTMLElement | undefined)?.focus();
}

function say() {
  if (!sending && words.value.trim()) emit('say', words.value.trim());
}

function sayOnEnter(event: KeyboardEvent) {
  // Enter may be choosing among what an input method offers
  if (event.isComposing) return;
  event.preventDefault();
  say();
}
</script>
