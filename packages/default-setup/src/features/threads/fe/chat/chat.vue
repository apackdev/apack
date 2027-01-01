<template>
  <Setup v-if="shell.isOnboarding.value" class="h-full" />
  <div v-else ref="page" class="flex h-full min-h-0 overflow-hidden">
    <template v-if="beside === 'threads'">
      <ThreadSidebar :style="{ width: `${sidebarWidth}px` }" @open="send" @close="beside = null" />
      <PanelResizer label="Resize thread sidebar" orientation="horizontal" @resize="resizeSidebar" @click="beside = null" />
    </template>
    <template v-else-if="beside === 'dashboard'">
      <div class="min-w-0 shrink-0 overflow-hidden border-r border-line" :style="{ width: `${dashboardWidth}%` }">
        <AgentCanvas inline />
      </div>
      <PanelResizer label="Resize artifacts" orientation="horizontal" @resize="resizeDashboard" />
    </template>

    <div class="flex min-w-0 flex-1 flex-col overflow-hidden bg-surface" :class="!hasTabs && 'pt-2'">
      <InlineTabBar :visible="hasTabs && !isShut" @close="hasTabs = false" />
      <!-- Shut, it goes on as it is with no height, out of the reach of the keys: what is written and attached stays there -->
      <div class="flex min-h-0 flex-col overflow-hidden" :class="isShut ? 'h-0' : 'flex-grow'" :inert="isShut || undefined">
        <Conversation
          ref="conversation"
          :thread="thread"
          :messages="messages"
          :is-complete="isComplete"
          :failure="open?.failure"
          :pagination="pagination"
          :focus-message-id="focusMessageId"
          :is-working="isWorking"
          :quote="quote"
          @load-older="sendChat({ type: 'LOAD_MORE_MESSAGES' })"
          @read-again="sendChat({ type: 'READ_AGAIN' })"
          @focus-shown="sendChat({ type: 'FOCUSED_MESSAGE_SHOWN' })"
          @open-picture="openPicture"
          @resend="resend"
          @turn-back="turnBack"
        />
        <!-- One that is taller than the chat, with much attached to it, is cut off at its top: what sends it stays in view -->
        <div class="flex max-h-full w-full shrink-0 flex-col justify-end overflow-hidden">
          <Composer
            ref="composer"
            :where="where"
            :chosen="known"
            :messages="messages"
            :is-working="isWorking"
            :can-stop="isWorking || thread.turn?.state === 'waiting'"
            :folder="thread.cwd"
            :quick-prompts-at="chat?.data.quickPromptCursor ?? null"
            :is-dictating="chat?.data.isDictating ?? false"
            :say="say"
            @stop="thread.id && actions.stop(thread.id)"
            @choose="choose"
            @start-anew="startAnew"
            @turn-back="(message, how) => turnBack(message, how, true)"
            @open-picture="openPicture"
            @show-folder="openSurface('code', { type: 'explorer.SET_BASE_DIRECTORY', path: thread.cwd! })"
            @close-quick-prompts="sendChat({ type: 'CLOSE_QUICK_PROMPTS' })"
            @show="shell.showChat"
          />
        </div>
      </div>
      <RecentThreads
        class="shrink-0"
        :has-sidebar="beside === 'threads'"
        :has-artifacts="beside === 'dashboard'"
        :has-tabs="hasTabs"
        @open-thread-chat="(threadId) => send({ type: 'OPEN_THREAD_CHAT', threadId })"
        @view-dashboard="viewDashboard"
        @toggle-inline-dashboard="beside = beside === 'dashboard' ? null : 'dashboard'"
        @toggle-thread-sidebar="sendChat({ type: 'TOGGLE_THREADS' })"
        @toggle-inline-tabs="hasTabs = !hasTabs"
        @new-thread="startChat({})"
        @new-thread-in-project="(folder) => startChat({ folder })"
        @new-thread-no-project="startChat({ pickFolder: true })"
        @new-thread-as-child="(parentThreadId) => send({ type: 'CREATE_CHILD_THREAD', parentThreadId })"
      />
    </div>

    <Dialog
      :open="asked !== undefined"
      role="alertdialog"
      size="sm"
      :title="TURN_BACK[askedHow].title"
      :description="TURN_BACK[askedHow].text"
      :action="TURN_BACK[askedHow].action"
      @update:open="asked = undefined"
      @submit="confirmTurnBack"
    >
      <Checkbox v-model="isLastQuestion" label="Don't ask again" />
    </Dialog>
    <ImageLightbox v-model="isPictureOpen" :image-src="picture" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { within } from '@apackdev/state';
import { focusUnlessCovered, isChatShut, useShell } from '@apackdev/sdk/fe';
import Checkbox from '@apackdev/ui/design/Checkbox';
import Dialog from '@apackdev/ui/design/Dialog';
import ImageLightbox from '@apackdev/ui/design/ImageLightbox';
import PanelResizer from '@apackdev/ui/design/PanelResizer';
import Setup from '#extensions/app/Setup.vue';
import type { Choice, Where } from '#features/agents/be/agents.ts';
import type { Chosen } from '#features/agents/be/views.ts';
import { openSurface, useFeature, useSettings, useState } from '#generated/fe.ts';
import type { ShownMessage } from '../../be/types.ts';
import AgentCanvas from '../canvas/agent/canvas.vue';
import type { NewChat } from '../state/active-chat.ts';
import { shownMessages } from '../state/messages.ts';
import { defaultChatThread } from '../state/shared.ts';
import * as actions from './chat-actions.ts';
import { useSaying, type Written } from './composables/useSaying.ts';
import Conversation from './Conversation.vue';
import InlineTabBar from './inline-tab-bar.vue';
import Composer from './input.vue';
import { anotherQuote } from './quotes.ts';
import RecentThreads from './recent-threads.vue';
import ThreadSidebar from './thread-sidebar.vue';
import { TURN_BACK, type TurnBack } from './turn-back.ts';

/** The chat: a thread and what is said in it, or one that is about to be started */
const shell = useShell();
const settings = useSettings('threads');
const { send, child } = useState('threads');
const { state: chat, send: sendChat } = useState(() => child('activeChat'));

const conversation = useTemplateRef('conversation');
const composer = useTemplateRef('composer');

// ─── What is shown ──────────────────────────────────────────────────
const open = computed(() => (chat.value && within(chat.value, 'open.page') ? chat.value.data : undefined));
const thread = computed(() => chat.value?.data.currentThread ?? defaultChatThread);
const messages = computed(() => (open.value ? shownMessages(open.value) : []));
const pagination = computed(() => chat.value?.data.messagePagination ?? { hasMore: false, isLoading: false });
const isComplete = computed(() => !pagination.value.isLoading && messages.value.length >= (open.value?.messageIds.length ?? 0));
const isWorking = computed(() => ['queued', 'running'].includes(thread.value.turn?.state ?? ''));
const focusMessageId = computed(() => {
  const { threadId, messageId } = chat.value?.data.focusMessage ?? {};
  return threadId === thread.value.id ? messageId : undefined;
});
const quote = ref(anotherQuote());

const picture = ref('');
const isPictureOpen = ref(false);
function openPicture(src: string) {
  picture.value = src;
  isPictureOpen.value = true;
}

// ─── Who answers ────────────────────────────────────────────────────
/** What was chosen for a chat that has not started */
const newChat = computed((): NewChat => (chat.value && within(chat.value, 'empty') ? chat.value.data.newChat : {}));
/** The thread that is open, or how one is to start, with the agent as far as one was chosen */
const place = computed((): Where => (thread.value.id ? { threadId: thread.value.id, agent: thread.value.agent } : newChat.value));
const { view } = useFeature('agents');
const agents = view.agents();
/** What the agents say of each: who answers, and how that one works. That of a new chat is there before one is started */
const ofThread = view.chosen(() => (thread.value.id ? place.value : undefined));
const ofNewChat = view.chosen(() => newChat.value, { keepPrevious: true });
/** What was known last stands while that of another thread is read. A new chat has nothing of the thread that was left */
const known = computed<Chosen | undefined>((before) => {
  if (!thread.value.id) return ofNewChat.data;
  return ofThread.data ?? (ofThread.status === 'loading' ? before : undefined);
});
const agent = computed(() => place.value.agent ?? known.value?.agent);
/** Where a message goes */
const where = computed((): Where => ({ ...place.value, agent: agent.value }));

function choose(choice: Choice) {
  // A model is one of the agent's, whichever that is by the time the message is sent
  sendChat({ type: 'CHOOSE', choice: { agent: agent.value, ...leftBehind(choice), ...choice } });
  if (thread.value.id) void actions.choose(thread.value.id, choice);
}

/** A mode goes along to another agent. Which one does everything unasked, the user says of each, as in a thread (`makingsFor`) */
function leftBehind(choice: Choice): Choice {
  if (choice.agent === undefined || choice.agent === agent.value) return {};
  const { modes = [] } = agents.data?.find(({ id }) => id === agent.value) ?? {};
  return modes.find(({ id }) => id === newChat.value.mode)?.unasked ? { mode: undefined } : {};
}

// A thread the user opens is written in at once. One that is shown to them leaves the keys where they are, in another text maybe
watch(
  () => thread.value.id,
  async () => {
    const by = chat.value?.data.openedBy;
    if (by === 'closing') {
      // A tab that is closed by a key gives them to the one beside it, once it is gone. Closed by the pointer, nothing has them
      await new Promise(requestAnimationFrame);
      if (document.activeElement !== document.body) return;
    } else if (by !== 'user') return;
    focusUnlessCovered(() => composer.value?.focus());
  },
);

// ─── What the user says ─────────────────────────────────────────────
const saying = useSaying(
  () => thread.value.id,
  () => where.value,
);
function say(written: Written) {
  conversation.value?.scrollToNext();
  return saying.say(written);
}

/** Leaves the thread that is open, for one that the next message starts */
function startChat(chat: NewChat) {
  shell.showChat();
  quote.value = anotherQuote(quote.value);
  saying.startAnew();
  sendChat({ type: 'START_CHAT', chat });
  composer.value?.focus();
}

/** The same with the agent that this is with, in its folder, or asking for one where this does. It works as in any new one */
function startAnew() {
  const { cwd: folder, asksFolder } = thread.value;
  const where = folder ? { folder } : asksFolder && { pickFolder: true };
  startChat({ ...newChat.value, agent: agent.value, ...where });
}

function resend(message: ShownMessage) {
  conversation.value?.scrollToNext();
  void saying.sayAgain(message);
}

// ─── Going back ─────────────────────────────────────────────────────
/** What the user is asked about before it is done */
const asked = shallowRef<{ message: ShownMessage; how: TurnBack }>();
/** How, which the question goes on saying as it closes */
const askedHow = ref<TurnBack>('revert');
const isLastQuestion = ref(false);

/** Goes back to a message, whose words are to be said another way then. A choice made of several is not asked about */
async function turnBack(message: ShownMessage, how: TurnBack, isChosen = false) {
  if (message.status) return takeBack(message);
  if (!isChosen && !settings.value.value?.chat.skipRevertConfirm) {
    askedHow.value = how;
    isLastQuestion.value = false;
    asked.value = { message, how };
    return;
  }
  const threadId = thread.value.id!;
  const outcome =
    how === 'summarize' ? await actions.summarize(threadId, message.id) : await actions.revert(threadId, message.id, how === 'restore');
  if (outcome.ok) composer.value?.fill(message);
}

function confirmTurnBack() {
  const { message, how } = asked.value!;
  asked.value = undefined;
  if (isLastQuestion.value) void settings.set({ path: ['chat', 'skipRevertConfirm'], value: true });
  void turnBack(message, how, true);
}

/** Takes a message that no agent was given back to where it was written. One that an agent was given by now stays */
async function takeBack(message: ShownMessage) {
  if (message.status === 'queued' && !(await actions.unqueue(message.id)).ok) return;
  actions.dismiss(message.id);
  composer.value?.fill(message);
}

// ─── What stands beside it ──────────────────────────────────────────
const page = useTemplateRef('page');
const beside = computed({
  get: () => chat.value?.data.beside ?? null,
  set: (shown) => sendChat({ type: 'SHOW_BESIDE', beside: shown }),
});
const hasTabs = ref(false);

/** The canvas has the window, and of this there is the bar alone */
const isShut = computed(() => isChatShut(shell.panelSizes.value));
watch(beside, (shown) => shown && shell.showChat());
watch(isShut, () => {
  if (isShut.value) beside.value = null;
});
// It shows what the thread that was open made
watch(
  () => thread.value.id,
  () => {
    if (beside.value === 'dashboard') beside.value = null;
  },
);

/** Shows what was made in the thread that is open on the canvas, which this may stand over */
function viewDashboard() {
  shell.restoreChat();
  openSurface('threads', { type: 'VIEW_DASHBOARD' });
}

/** In pixels; of the dashboard in percent of the page */
const sidebarWidth = ref(260);
const dashboardWidth = ref(45);
/** What the chat keeps at least, and the dashboard too */
const LEAST = 400;

function resizeSidebar(by: number) {
  const width = sidebarWidth.value + by;
  if (width >= 160 && width <= 320 && page.value!.clientWidth - width >= LEAST) sidebarWidth.value = width;
}
function resizeDashboard(by: number) {
  const all = page.value!.clientWidth;
  const width = (dashboardWidth.value / 100) * all + by;
  if (width >= LEAST && all - width >= LEAST) dashboardWidth.value = (width / all) * 100;
}
</script>
