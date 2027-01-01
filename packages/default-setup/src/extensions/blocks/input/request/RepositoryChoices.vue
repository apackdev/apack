<template>
  <div class="space-y-3">
    <p class="text-sm text-fg-muted">
      Trust it only if you know where it came from. Every agent{{ request.gitUnseen ? '' : ', and Git,' }} then goes by what its files name,
      also once they change.
    </p>
    <div class="flex flex-wrap gap-2">
      <Button
        v-for="{ trusted, label } in choices"
        :key="label"
        :variant="trusted ? 'solid' : 'soft'"
        :tone="trusted ? 'accent' : 'neutral'"
        :loading="sent?.trusted === trusted"
        :disabled="sending && sent?.trusted !== trusted"
        :aria-describedby="trusted ? undefined : id"
        @click="$emit('answer', { kind: 'repository', trusted })"
        >{{ label }}</Button
      >
      <DeclineButton :sending="sending" @click="$emit('decline')" />
    </div>
    <p :id="id" class="text-xs text-fg-subtle">{{ request.without }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';
import Button from '@apackdev/ui/design/Button';
import type { RepositoryRequest, RequestAnswer } from '#features/agents/be/types.ts';
import type { Sending } from './answering.ts';
import DeclineButton from './DeclineButton.vue';

/** May the agent go by what the repository names, for good, or is it to work without that in this thread? */
const { request, sending } = defineProps<{ request: RepositoryRequest; blockId: string; sending?: Sending }>();
defineEmits<{ answer: [answer: Extract<RequestAnswer, { kind: 'repository' }>]; decline: [] }>();

const id = useId();
const sent = computed(() => (typeof sending === 'object' && sending.kind === 'repository' ? sending : undefined));
const choices = computed(() => [
  { trusted: true, label: `Trust this ${request.isInRepository ? 'repository' : 'folder'}` },
  { trusted: false, label: 'Work without trusting it' },
]);
</script>
