<template>
  <section :aria-labelledby="id">
    <h4 :id="id" class="text-sm font-semibold text-fg">Goal</h4>
    <template v-if="goal">
      <p class="mt-2 flex flex-wrap items-center gap-2 text-xs text-fg-muted">
        <Badge :tone="STATES[goal.state].tone">{{ STATES[goal.state].name }}</Badge>
        {{ isOver ? `after ${formatCount(goal.turns, 'turn')}` : `${goal.turns} of at most ${formatCount(MAX_GOAL_TURNS, 'turn')}` }}
      </p>
      <p class="mt-2 max-w-prose whitespace-pre-wrap break-words text-sm text-fg">{{ goal.text }}</p>
    </template>
    <p v-else class="mt-0.5 text-xs text-fg-subtle">It works towards one turn after turn, without you, until it says that it is there.</p>

    <WordsForm
      v-if="isWriting"
      ref="form"
      v-model="words"
      class="mt-3"
      label="What it is to work towards"
      :action="goal?.state === 'active' ? 'Change' : 'Start'"
      :sending="asked !== undefined"
      @say="give"
      @back="write(false)"
    />
    <div v-else class="mt-3 flex flex-wrap gap-2">
      <Button v-if="goal" size="sm" :loading="asked === flow.words" :disabled="asked !== undefined" @click="say(flow.words)">
        {{ flow.label }}
      </Button>
      <Button ref="opener" size="sm" :disabled="asked !== undefined" @click="write(true)">
        {{ !goal ? 'Give it a goal…' : isOver ? 'Another goal…' : 'Change…' }}
      </Button>
      <Button v-if="goal" size="sm" variant="ghost" :loading="asked === 'clear'" :disabled="asked !== undefined" @click="clear">
        Clear
      </Button>
    </div>
    <p v-if="problem" role="alert" class="mt-2 text-sm text-danger">{{ problem }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useId, useTemplateRef } from 'vue';
import type { IdOf } from '@apackdev/sdk/define';
import { useSurfaceDraft } from '@apackdev/sdk/fe';
import Badge, { type BadgeTone } from '@apackdev/ui/design/Badge';
import Button from '@apackdev/ui/design/Button';
import { formatCount } from '@apackdev/ui/format';
import { ask } from '#generated/events.ts';
import { ref as featureRef } from '#generated/ref.ts';
import WordsForm from '#extensions/blocks/input/request/WordsForm.vue';
import type { AgentGoal } from '#features/agents/be/types.ts';
import { MAX_GOAL_TURNS } from '#features/agents/limits.ts';

/** What an agent works towards by itself, turn after turn. What comes of a change to it is said in the chat */
const { threadId, agent, goal } = defineProps<{
  threadId: IdOf;
  /** The agent, by its id */
  agent: string;
  goal?: AgentGoal;
}>();

const STATES = {
  active: { name: 'Working towards it', tone: 'accent' },
  paused: { name: 'Paused', tone: 'neutral' },
  reached: { name: 'Reached', tone: 'success' },
  ended: { name: 'Not reached', tone: 'warning' },
} as const satisfies Record<AgentGoal['state'], { name: string; tone: BadgeTone }>;

const id = useId();
const isOver = computed(() => goal?.state === 'reached' || goal?.state === 'ended');
/** What has it stop, or go on */
const flow = computed(() => {
  if (goal?.state === 'active') return { words: 'pause', label: 'Pause' };
  return { words: 'resume', label: isOver.value ? 'Go on' : 'Resume' };
});

const words = useSurfaceDraft(featureRef('threads'), `goal:${threadId}:${agent}`, '');
const isWriting = ref(words.value !== '');
const form = useTemplateRef<InstanceType<typeof WordsForm>>('form');
const opener = useTemplateRef<InstanceType<typeof Button>>('opener');

async function write(on: boolean) {
  if (!on) words.value = '';
  else if (!isOver.value) words.value ||= goal?.text ?? '';
  isWriting.value = on;
  await nextTick();
  if (on) form.value?.focus();
  else (opener.value?.$el as HTMLElement | undefined)?.focus();
}

/** What was asked for and isn't answered yet, as it is said after `/goal` */
const asked = ref<string>();
const problem = ref<string>();

async function say(text: string): Promise<boolean> {
  if (asked.value !== undefined) return false;
  asked.value = text;
  problem.value = undefined;
  const outcome = await ask('agents', 'slash', { threadId, agent, name: 'goal', text });
  asked.value = undefined;
  if (!outcome.ok) problem.value = outcome.failure.message;
  return outcome.ok;
}

/** A goal takes the place of the one there is, and is worked towards from then on */
async function give(text: string) {
  if (await say(text)) await write(false);
}

async function clear() {
  // The button goes with the goal
  if (await say('clear')) (opener.value?.$el as HTMLElement | undefined)?.focus();
}
</script>
