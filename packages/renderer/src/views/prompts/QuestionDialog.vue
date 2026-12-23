<template>
  <Dialog
    open
    size="sm"
    :title="question.title"
    :action="question.action"
    :action-disabled="!answer || !!problem"
    @submit="question.settle(answer)"
    @update:open="question.settle(undefined)"
  >
    <TextField
      v-model="written"
      :label="question.label ?? question.title"
      :hide-label="!question.label"
      :placeholder="question.placeholder"
      :error="isTouched ? problem : undefined"
      @update:model-value="isTouched = true"
    />
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import Dialog from '@apackdev/ui/design/Dialog';
import TextField from '@apackdev/ui/design/TextField';
import type { AskedPrompt } from '@/runtime/prompts';

const props = defineProps<{ question: Extract<AskedPrompt, { kind: 'ask' }> }>();

const written = ref(props.question.value ?? '');
const answer = computed(() => written.value.trim());
const isTouched = ref(false);
/** Nothing written yet is no mistake: the button waits for it */
const problem = computed(() => (answer.value ? props.question.validate?.(answer.value) : undefined));
</script>
