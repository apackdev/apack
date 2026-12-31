<template>
  <ChoicesOrWords
    :block-id="blockId"
    draft="change"
    opener="Request changes…"
    label="What should change?"
    action="Request changes"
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
      :aria-describedby="noted(about)"
      @click="$emit('answer', { kind: 'plan', decision, ...(decision !== 'deny' && mode && { mode }) })"
      >{{ label }}</Button
    >
    <template #notes>
      <div v-if="modes.length > 0" class="flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
        <span :id="`${id}-mode`">Once approved, the agent works in the mode</span>
        <Select v-model="mode" label="Mode once approved" hide-label size="sm" :options="modes" :disabled="sending !== undefined" />
      </div>
      <p :id="`${id}-afresh`" class="text-xs text-fg-subtle">
        In a new thread, the agent starts with only the plan, not this conversation.
      </p>
    </template>
  </ChoicesOrWords>
</template>

<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import Button from '@apackdev/ui/design/Button';
import Select from '@apackdev/ui/design/Select';
import { useFeature } from '#generated/fe.ts';
import type { PlanRequest, RequestAnswer } from '#features/agents/be/types.ts';
import { useAsker, type Sending } from './answering.ts';
import ChoicesOrWords from './ChoicesOrWords.vue';

/** Shall it do what it planned, and in which mode? */
const { request, blockId, sending } = defineProps<{ request: PlanRequest; blockId: string; sending?: Sending }>();
defineEmits<{ answer: [answer: Extract<RequestAnswer, { kind: 'plan' }>] }>();

/** Each with the notes under the buttons that are about it */
const DECISIONS = [
  { decision: 'approve', label: 'Approve', about: ['mode'] },
  { decision: 'approve-afresh', label: 'Approve in a new thread', about: ['afresh', 'mode'] },
  { decision: 'deny', label: 'Deny', about: [] },
] as const;

const id = useId();
/** Those of the notes that are there, by their ids */
const noted = (about: readonly string[]) =>
  about.flatMap((note) => (note === 'mode' && modes.value.length === 0 ? [] : `${id}-${note}`)).join(' ') || undefined;

const asker = useAsker(blockId);
const chosen = useFeature('agents').view.chosen(() => asker.value && { threadId: asker.value.threadId, agent: asker.value.agent.id });
/** Those it can be carried out in. Its goal keeps it in the one that it needs for that */
const modes = computed(() => {
  if (!chosen.data || chosen.data.isModeHeld) return [];
  const { modes: all } = asker.value!.agent;
  return all.filter(({ plans }) => !plans).map(({ id: value, label }) => ({ value, label }));
});

const taken = ref<string>();
/** The one that was chosen here, the one the thread was put in while the plan waits, or the one it was meant to be */
const mode = computed({
  get: () =>
    modes.value.length === 0
      ? undefined
      : (taken.value ?? modes.value.find(({ value }) => value === chosen.data?.mode)?.value ?? request.mode),
  set: (next) => {
    taken.value = next;
  },
});
const sent = computed(() => (typeof sending === 'object' && sending.kind === 'plan' ? sending : undefined));
</script>
