<template>
  <ChoicesOrWords
    :block-id="blockId"
    draft="change"
    opener="Ask for a change…"
    label="What should be different?"
    action="Ask for the change"
    :sending="sending !== undefined"
    @say="(words) => $emit('answer', { kind: 'plan', decision: 'revise', words })"
  >
    <Button
      v-for="{ decision, label, about } in DECISIONS"
      :key="decision"
      :variant="decision === 'approve' ? 'solid' : 'soft'"
      :tone="decision === 'approve' ? 'accent' : 'neutral'"
      :loading="sent?.decision === decision"
      :disabled="sending && sent?.decision !== decision"
      :aria-describedby="about.map((note) => `${id}-${note}`).join(' ') || undefined"
      @click="$emit('answer', { kind: 'plan', decision })"
      >{{ label }}</Button
    >
    <template #notes>
      <p :id="`${id}-afresh`" class="text-xs text-fg-subtle">
        With a fresh start, a new thread carries it out and knows nothing but the plan
      </p>
      <SettingsNote
        v-if="request.settings"
        :id="`${id}-settings`"
        lead="Once it is approved,"
        :settings="request.settings"
        :schema="asker?.settings"
      />
    </template>
  </ChoicesOrWords>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';
import Button from '@apackdev/ui/design/Button';
import type { PlanRequest, RequestAnswer } from '#features/agents/be/types.ts';
import { useAsker, type Sending } from './answering.ts';
import ChoicesOrWords from './ChoicesOrWords.vue';
import SettingsNote from './SettingsNote.vue';

/** Shall it do what it planned? */
const { request, blockId, sending } = defineProps<{ request: PlanRequest; blockId: string; sending?: Sending }>();
defineEmits<{ answer: [answer: Extract<RequestAnswer, { kind: 'plan' }>] }>();

/** Each with the notes under the buttons that are about it */
const DECISIONS = [
  { decision: 'approve', label: 'Approve', about: ['settings'] },
  { decision: 'approve-afresh', label: 'Approve with a fresh start', about: ['afresh', 'settings'] },
  { decision: 'deny', label: 'Deny', about: [] },
] as const;

const id = useId();
const asker = useAsker(blockId);
const sent = computed(() => (typeof sending === 'object' && sending.kind === 'plan' ? sending : undefined));
</script>
