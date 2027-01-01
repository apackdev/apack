<template>
  <div
    ref="block"
    role="group"
    :aria-label="name"
    :tabindex="isForGood ? -1 : undefined"
    class="space-y-3"
    :class="!isOver && 'w-[480px] max-w-full'"
  >
    <PermissionDetails v-if="request.kind === 'permission'" :request="request" />
    <RepositoryDetails v-else-if="request.kind === 'repository'" :request="request" />
    <Button v-else-if="request.kind === 'plan'" variant="link" tone="accent" @click="showPlan(request.artifactId)">Open plan</Button>

    <RequestAnswered v-if="isOver" :request="request" :answer="answer" :closed="closed" />
    <component
      :is="KINDS[request.kind]"
      v-else
      ref="asking"
      :request="request"
      :block-id="blockId"
      :sending="sending"
      @answer="send"
      @decline="decline"
    />
    <p v-if="problem" role="alert" class="text-sm text-danger">{{ problem }}</p>
    <div v-if="unsaid" class="flex items-start gap-2 text-sm text-fg-muted">
      <p class="min-w-0 whitespace-pre-wrap break-words">You wrote: {{ unsaid }}</p>
      <CopyButton :text="unsaid" label="Copy text" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useTemplateRef, watch, type Component } from 'vue';
import { notify } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import CopyButton from '@apackdev/ui/design/CopyButton';
import type { IdOf } from '@apackdev/sdk/define';
import { ask, sendToSurface } from '#generated/events.ts';
import type { AgentRequest, RequestAnswer } from '#features/agents/be/types.ts';
import { letGoOfBlock } from './parts/block-draft.ts';
import FolderChoices from './request/FolderChoices.vue';
import InputForm from './request/InputForm.vue';
import PermissionChoices from './request/PermissionChoices.vue';
import PermissionDetails from './request/PermissionDetails.vue';
import PlanChoices from './request/PlanChoices.vue';
import QuestionForm from './request/QuestionForm.vue';
import RepositoryChoices from './request/RepositoryChoices.vue';
import RepositoryDetails from './request/RepositoryDetails.vue';
import RequestAnswered from './request/RequestAnswered.vue';
import type { Instead, Sending } from './request/answering.ts';
import { focusFirst, isNextToPress, noteAnswered } from './request/focus.ts';

/** Something an agent asks the user on its turn: what it needs, the ways to answer, and what was answered once it was */
const { request, closed, threadId, messageId, blockId } = defineProps<{
  request: AgentRequest;
  /** What was answered, but for what is to be kept secret */
  answer?: RequestAnswer;
  /** Nothing waits for an answer any more */
  closed?: true;
  threadId: IdOf;
  messageId: IdOf;
  blockId: IdOf;
}>();

// What the chat gives every block that takes an answer is not for this one, which keeps its own
defineOptions({ inheritAttrs: false });

const KINDS: Record<AgentRequest['kind'], Component> = {
  permission: PermissionChoices,
  plan: PlanChoices,
  question: QuestionForm,
  input: InputForm,
  folder: FolderChoices,
  repository: RepositoryChoices,
};
const NAMES = { plan: 'Plan', question: 'Question', folder: 'Folder', repository: 'Repository' };
/** For a screen reader. The message above says it in full */
const name = computed(() => ('title' in request ? request.title : NAMES[request.kind]));

/** What trusting a repository allows is not for this thread alone, and runs at once */
const isForGood = computed(() => request.kind === 'repository');

const block = useTemplateRef<HTMLElement>('block');
const asking = useTemplateRef<{ $el: HTMLElement }>('asking');

/** Kept once the answer was taken, until the block is closed: its row says so a moment later */
const sending = ref<Sending>();
const problem = ref<string>();
/** Nothing waited for the answer that was sent, whatever the row still says */
const isGone = ref(false);
const isOver = computed(() => closed === true || isGone.value);
watch(isOver, () => isOver.value && letGoOfBlock(blockId), { immediate: true });
/** What the person wrote that did not reach the agent, for them to take along */
const unsaid = ref<string>();
/** What had the focus as the answer was sent. It can't be pressed meanwhile, and loses it */
let pressed: HTMLElement | null = null;

async function send(answer: RequestAnswer, instead?: Instead) {
  if (!begin(answer)) return;
  const outcome = await ask('agents', 'answer', { messageId, blockId, response: answer });
  if (!outcome.ok) {
    const { kind, message } = outcome.failure;
    if (kind !== 'gone') return again(message);
    isGone.value = true;
    unsaid.value = wordsIn(answer, instead);
    notify({ kind: 'warning', title: 'Your answer came too late', text: message });
    return;
  }
  const started = outcome.value.threadId;
  if (started) sendToSurface('threads', { type: 'OPEN_THREAD_CHAT', threadId: started });
  if (!instead) return;
  // A "no" has ended the turn: what to do instead is the next thing said to the agent
  const told = await ask('agents', 'send', { threadId, ...instead });
  if (told.ok) return;
  unsaid.value = instead.text;
  notify({ kind: 'error', title: "Couldn't send your instructions", text: told.failure.message });
}

/** Ends the turn, which has nothing to go on with */
async function decline() {
  if (!begin('nothing')) return;
  const outcome = await ask('agents', 'stop', { threadId });
  if (!outcome.ok) await again(outcome.failure.message);
}

function begin(what: Sending): boolean {
  if (sending.value) return false;
  noteAnswered(block.value!);
  pressed = document.activeElement as HTMLElement | null;
  problem.value = undefined;
  sending.value = what;
  return true;
}

/** Says why it did not arrive, with everything as it was before it was sent */
async function again(message: string) {
  sending.value = undefined;
  problem.value = message;
  await nextTick();
  if (block.value?.contains(pressed)) pressed!.focus();
}

/** What of an answer the person wrote themselves */
function wordsIn(answer: RequestAnswer, instead?: Instead): string {
  if (answer.kind === 'question') {
    const written = Object.values(answer.answers).flatMap(({ words }) => words ?? []);
    return written.join('\n');
  }
  return (answer.kind === 'plan' ? answer.words : instead?.text) ?? '';
}

const showPlan = (artifactId: string) => sendToSurface('threads', { type: 'SELECT_ARTIFACT', artifactId });

onMounted(() => {
  if (!asking.value || !isNextToPress()) return;
  // A second press that was meant for the request before must not answer such a one: the answers are a tab further
  if (isForGood.value) block.value!.focus();
  else focusFirst(asking.value.$el);
});
</script>
