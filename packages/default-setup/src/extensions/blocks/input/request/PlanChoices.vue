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
import Select, { type SelectOption } from '@apackdev/ui/design/Select';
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
const { view } = useFeature('agents');
const where = () => asker.value && { threadId: asker.value.threadId, agent: asker.value.agent.id };
const chosen = view.chosen(where);
const models = view.models(where);

/**
 * The mode it is carried out in where nobody chooses one: that from before the agent planned, or the one that the thread was put in while
 * the plan waits. `null` is for settings that are of no mode
 */
const byItself = computed(() => {
  const now = asker.value?.agent.modes.find(({ id }) => id === chosen.data?.mode);
  return (now?.plans ? request.mode : now?.id) ?? null;
});
const AS_IT_IS = { value: null, label: 'Custom', description: 'Its settings as you chose them one by one' };

/** Those it can be carried out in, as far as the agent can be in them there. Its goal keeps it in the one that it needs for that */
const modes = computed((): SelectOption<string | null>[] => {
  if (!chosen.data || chosen.data.isModeHeld) return [];
  const without = models.data?.withoutModes ?? {};
  const own = asker
    .value!.agent.modes.filter(({ plans }) => !plans)
    .map(({ id: value, label }) => ({ value, label, description: without[value], disabled: value in without }));
  return byItself.value === null ? [...own, AS_IT_IS] : own;
});

const taken = ref<string | null>();
/** The one that was chosen here, or the one it is in by itself. Where it can't be in that, the one in which it asks about the most */
const mode = computed({
  get: () => {
    const open = modes.value.flatMap(({ value, disabled }) => (disabled ? [] : [value]));
    return open.find((each) => each === taken.value) ?? (open.includes(byItself.value) ? byItself.value : open[0]);
  },
  set: (next) => {
    taken.value = next;
  },
});
const sent = computed(() => (typeof sending === 'object' && sending.kind === 'plan' ? sending : undefined));
</script>
