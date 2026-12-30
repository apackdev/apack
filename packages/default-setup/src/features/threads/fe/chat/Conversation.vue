<template>
  <div class="@container relative flex min-h-0 w-full flex-grow flex-col overflow-hidden">
    <LoadState v-if="messages.length" :of="reading" what="the messages" />
    <div ref="scroller" class="isolate flex min-h-0 flex-1 flex-col overflow-y-auto" @scroll="onScroll">
      <LoadState v-if="!messages.length && (failure !== undefined || !isComplete)" :of="reading" what="the messages" />
      <p v-else-if="!messages.length && !thread.instructions" class="m-auto max-w-sm text-center italic text-fg-subtle">{{ quote }}</p>
      <!-- As wide as what a message is written in, with whatever a scrollbar takes beside it -->
      <div v-else ref="content" class="ml-[10cqw] w-[80cqw] space-y-1 py-2">
        <div v-if="pagination.hasMore" class="flex justify-center py-3">
          <Button variant="ghost" size="sm" :loading="pagination.isLoading" @click="loadOlder">Load older messages</Button>
        </div>
        <section v-if="thread.instructions" aria-label="Instructions" class="mb-3 rounded-lg border border-line bg-raised px-4 py-3">
          <h2 class="mb-1 text-xs font-medium text-fg-subtle">Instructions</h2>
          <TiptapEditor class="text-sm leading-relaxed text-fg-muted" mode="viewer" variant="chat" :model-value="thread.instructions" />
        </section>
        <!-- A viewer for each thread: one that was given another's messages would scroll as if they had come in -->
        <ConversationViewer
          v-if="visible.length"
          :key="thread.id"
          :messages="visible"
          @rendered="onRendered"
          @image-click="emit('open-picture', $event)"
        >
          <template #default="{ id, content: words }">
            <ChatMessage
              v-if="byId.has(id)"
              :message="byId.get(id)!"
              :thread-id="thread.id!"
              :is-tail="tail.has(id)"
              @open-picture="emit('open-picture', $event)"
              @resend="emit('resend', byId.get(id)!)"
              @turn-back="emit('turn-back', byId.get(id)!, $event)"
            >
              <component :is="words" />
            </ChatMessage>
          </template>
        </ConversationViewer>
        <p v-if="activity" class="flex items-center gap-2 px-2 pb-3 text-sm text-fg-subtle"><Spinner size="sm" /> {{ activity }}</p>
      </div>
    </div>
    <!-- What goes on below fades out. At the end nothing does, and the buttons of the last message stand there -->
    <div
      class="pointer-events-none absolute bottom-0 left-0 right-4 h-10 bg-gradient-to-b from-surface/0 to-surface transition-opacity"
      :class="isAtEnd && 'opacity-0'"
    />
    <ScrollToBottomFob :visible="!isAtEnd && messages.length > 0" @click="scroller && scrollToEnd(scroller)" />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, useTemplateRef, watch } from 'vue';
import type { Read } from '@apackdev/state';
import ConversationViewer from '@apackdev/ui/components/tiptap/ConversationViewer';
import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';
import Button from '@apackdev/ui/design/Button';
import LoadState from '@apackdev/ui/design/LoadState';
import ScrollToBottomFob from '@apackdev/ui/design/ScrollToBottomFob';
import { scrollToEnd } from '@apackdev/ui/composables/scrollToEnd';
import Spinner from '@apackdev/ui/design/Spinner';
import type { AgentThreadData, ShownMessage } from '../../be/types.ts';
import { COMPACTING, wordsOf } from './delay.ts';
import ChatMessage from './message.vue';
import { createScrollPositioning } from './scroll-positioning.ts';
import type { TurnBack } from './turn-back.ts';

/** What was said in a thread, kept at its end for as long as the reader is there */
const props = defineProps<{
  /** The thread without its messages. One that has not started has no id */
  thread: Read<AgentThreadData>;
  messages: readonly ShownMessage[];
  /** Whether those are all there are to show: none is still being read */
  isComplete: boolean;
  /** Why they could not be read */
  failure?: string;
  pagination: { readonly hasMore: boolean; readonly isLoading: boolean };
  /** The message to bring into view */
  focusMessageId?: string;
  /** Its agent is at work, so the end is followed as it grows */
  isWorking: boolean;
  /** What stands there while nothing was said */
  quote: string;
}>();

const emit = defineEmits<{
  'load-older': [];
  'read-again': [];
  /** The message to bring into view is there, or is as shown as it can be */
  'focus-shown': [];
  'open-picture': [src: string];
  resend: [message: ShownMessage];
  'turn-back': [message: ShownMessage, how: TurnBack];
}>();

/** How close to an end counts as being there, in pixels */
const NEAR = 100;

const scroller = useTemplateRef('scroller');
const content = useTemplateRef('content');

const reading = computed(() => ({
  data: props.messages.length > 0 ? props.messages : undefined,
  error: props.failure,
  refresh: () => emit('read-again'),
}));

const visible = computed(() => props.messages.filter((message) => !message.compacted));
const byId = computed(() => new Map<string, ShownMessage>(visible.value.map((message) => [message.id, message])));
/** The last messages, from the last one on that an agent was given: what still can be done with one it was not given */
const tail = computed(() => {
  const start = visible.value.findLastIndex(({ sender, status }) => sender === 'user' && !status);
  return new Set<string>(visible.value.slice(Math.max(start, 0)).map(({ id }) => id));
});

/** What the agent does while nothing of it is to be seen yet, and why nothing more comes of it */
const activity = computed(() => {
  const { turn } = props.thread;
  if (turn?.state !== 'running') return undefined;
  if (turn.delay) return wordsOf(turn.delay);
  if (turn.reply) return undefined;
  if (!turn.compacts) return 'Thinking…';
  return turn.compactsFrom ? 'Summarizing…' : COMPACTING;
});

// ─── Where it is scrolled to ────────────────────────────────────────
const positioning = createScrollPositioning(
  (draw) => requestAnimationFrame(draw),
  (id) => cancelAnimationFrame(id),
);
watch(
  () => props.thread.id,
  () => positioning.reset(),
  { flush: 'sync' },
);
onUnmounted(() => positioning.reset());

const isAtEnd = ref(true);
/** Whether what comes next is the user's own, which is scrolled to from wherever they are */
let followsNext = false;
/** Where the messages stood as older ones were asked for, which are put above them */
let stood: { height: number; top: number } | undefined;
/** What was drawn last */
let drawn = { thread: props.thread.id, count: 0 };

function toEnd() {
  scroller.value?.scrollTo({ top: scroller.value.scrollHeight, behavior: 'instant' });
}

/** The box may be gone from the page by now: what moved it last is told in the frame after */
function onScroll({ currentTarget }: Event) {
  const { scrollHeight, scrollTop, clientHeight } = currentTarget as HTMLElement;
  isAtEnd.value = scrollHeight - scrollTop - clientHeight < NEAR;
  if (positioning.ready() && scrollTop < NEAR && !stood) loadOlder();
}

function loadOlder() {
  const { hasMore, isLoading } = props.pagination;
  if (!hasMore || isLoading || !scroller.value) return;
  stood = { height: scroller.value.scrollHeight, top: scroller.value.scrollTop };
  emit('load-older');
}

function onRendered() {
  if (!props.isComplete) return;
  const before = drawn;
  drawn = { thread: props.thread.id, count: props.messages.length };
  const isAnother = drawn.thread !== before.thread;
  if (isAnother) stood = undefined;

  if (stood) {
    const { height, top } = stood;
    const box = scroller.value!;
    stood = undefined;
    positioning.position(() => {
      box.scrollTop = top + box.scrollHeight - height;
    });
    return;
  }
  // A message that was looked for takes the place of the end
  if (showFocused()) return;

  const isLoad = isAnother || before.count === 0 || Math.abs(drawn.count - before.count) > 1;
  if (isLoad || followsNext) {
    followsNext = false;
    positioning.position(toEnd);
  } else {
    followEnd();
    // What was drawn may grow in the next frame, as code in it is coloured
    requestAnimationFrame(followEnd);
  }
}

function followEnd() {
  if (isAtEnd.value) toEnd();
}

/**
 * Brings the message that was looked for into view, and says whether the scrolling is its: it is once the message is
 * shown, and while its page is still to be read. One that a summary hides is as shown as it can be.
 */
function showFocused(): boolean {
  const id = props.focusMessageId;
  if (!id) return false;
  const row = scroller.value?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(id)}"]`);
  if (row) {
    positioning.position(() => row.scrollIntoView({ block: 'center' }));
    row.classList.add('focused');
    setTimeout(() => row.classList.remove('focused'), 1600);
    emit('focus-shown');
    return true;
  }
  if (!props.messages.find((message) => message.id === id)?.compacted) return true;
  emit('focus-shown');
  return false;
}

// One the chat has already draws nothing anew as it is looked for
watch(
  () => props.focusMessageId,
  async (id) => {
    await nextTick();
    if (id && props.isComplete) showFocused();
  },
);

// The viewer says when it drew. Where there is nothing for it to draw, there is none
watch(visible, async () => {
  if (visible.value.length) return;
  await nextTick();
  if (!visible.value.length) onRendered();
});

// What grows while its agent works is followed. What a reader opens in it is not: they are reading. Where the chat itself
// is made smaller, by another surface or by the window, its end would be left under its edge
watch(content, (element, _before, onCleanup) => {
  if (!element) return;
  const box = scroller.value!;
  const observer = new ResizeObserver((changes) => {
    if (props.isWorking || changes.some(({ target }) => target === box)) followEnd();
  });
  observer.observe(element);
  observer.observe(box);
  onCleanup(() => observer.disconnect());
});

defineExpose({
  /** Scrolls to what comes next, wherever the reader is: they just said it */
  scrollToNext() {
    followsNext = true;
  },
});
</script>

<style scoped>
/* The message a search led to, for as long as it takes to see which it is */
:deep(.focused) {
  border-radius: 0.5rem;
  box-shadow: 0 0 0 1px rgb(var(--warning) / 0.6);
}
</style>
