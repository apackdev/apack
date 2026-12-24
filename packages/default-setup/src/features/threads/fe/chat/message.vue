<template>
  <div
    :data-message-id="message.id"
    :data-sender="message.sender"
    class="arriving flex w-full pb-3"
    :class="isMarker ? 'justify-center' : isUser || (isFolded && message.asUser) ? 'justify-end' : 'justify-start'"
  >
    <div v-if="isMarker" class="flex w-full items-center gap-3 px-4 py-1">
      <div class="h-px flex-1 bg-line" />
      <Tooltip :text="message.isOpen ? 'Hide summarized messages' : 'Show summarized messages'">
        <Button
          variant="ghost"
          size="sm"
          :icon="message.isOpen ? ChevronUp : ChevronDown"
          :aria-expanded="message.isOpen"
          @click="setCompacted(message.id, !!message.isOpen)"
        >
          <span class="italic">{{ message.text }}</span>
        </Button>
      </Tooltip>
      <div class="h-px flex-1 bg-line" />
    </div>

    <div v-else-if="isFolded">
      <RowButton aria-expanded="false" @click="isOpen = true">
        <span class="text-xs italic">{{ aside.outcome }}</span>
        <span v-if="aside.context" class="ml-2 text-xs italic text-fg-subtle">{{ aside.context }}</span>
      </RowButton>
    </div>

    <template v-else-if="message.sender === 'system'">
      <Blocks v-if="message.blocks?.length" :blocks="message.blocks" :message="message" :thread-id="threadId" />
      <p v-else class="px-2 py-1 text-xs italic text-fg-subtle">{{ message.text }}</p>
    </template>

    <!-- Hidden and not left out where something else stands for it: its text is drawn once, into this very place -->
    <div v-show="!isMarker && !isFolded && message.sender !== 'system'" class="min-w-0 max-w-full">
      <div class="group relative">
        <!-- Over the edge between two messages, where neither has text, or over the line that says what one took: whoever points
             at that line reads it, as it is no part of what brings the buttons up -->
        <MessageToolbar
          class="pointer-events-none absolute -right-4 z-panel opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-has-[:focus-visible]:pointer-events-auto group-has-[:focus-visible]:opacity-100"
          :class="message.took ? '-bottom-7' : '-bottom-5'"
          :message="message"
          :thread-id="threadId"
          :is-tail="isTail"
          :can-fold="isOpen && (isLong || !!message.asideText)"
          @fold="isOpen = false"
          @resend="emit('resend')"
          @turn-back="emit('turn-back', $event)"
        />

        <!-- A click anywhere on a message that is cut short shows all of it, a press of the button at its foot among them -->
        <div
          role="presentation"
          class="relative overflow-hidden rounded-xl border"
          :class="[
            isUser ? 'border-line-strong bg-raised' : 'border-line',
            isUser && message.isCommand && 'border-accent/50',
            message.status === 'cancelled' && 'opacity-50',
            isCut && 'max-h-[200px] cursor-pointer',
          ]"
          @click="isCut && (isOpen = true)"
        >
          <div ref="content" class="px-4 py-3">
            <div v-if="files.length > 0 || images.length > 0" class="scrollbar-thin mb-2 flex items-end gap-2 overflow-x-auto">
              <ImageThumbnail
                v-for="image in images"
                :key="image.url"
                :src="image.url"
                :name="image.name"
                @click="emit('open-picture', image.url)"
              />
              <FileBlock v-for="file in files" :key="file.path" :file="file" class="shrink-0" />
            </div>
            <Blocks v-if="before.length > 0" class="mb-2" :blocks="before" :message="message" :thread-id="threadId" />
            <slot />
            <Blocks v-if="after.length > 0" :class="message.text && 'mt-3'" :blocks="after" :message="message" :thread-id="threadId" />
          </div>
          <div
            v-if="isCut"
            class="pointer-events-none absolute inset-x-0 bottom-0 flex h-20 items-end justify-center bg-gradient-to-t from-raised via-raised/90 to-transparent pb-2"
          >
            <Button variant="ghost" size="sm" :icon="ChevronDown" aria-expanded="false">Show more</Button>
          </div>
        </div>
      </div>

      <TurnUsage v-if="message.took" v-bind="message.took" class="mt-1.5 px-1" />
      <p v-if="message.status" class="mt-1 flex items-center justify-end gap-1.5 px-1 text-xs text-fg-subtle">
        <span class="h-1.5 w-1.5 rounded-full" :class="message.status === 'queued' ? 'animate-pulse bg-warning' : 'bg-fg-subtle'" />
        {{ message.status === 'queued' ? 'Queued' : 'Canceled' }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue';
import { ChevronDown, ChevronUp } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import RowButton from '@apackdev/ui/design/RowButton';
import Tooltip from '@apackdev/ui/design/Tooltip';
import TurnUsage from '#extensions/blocks/display/TurnUsage.vue';
import type { IdOf } from '@apackdev/sdk/define';
import type { ShownMessage } from '../../be/types.ts';
import { setCompacted } from './chat-actions.ts';
import FileBlock from './FileBlock.vue';
import ImageThumbnail from './ImageThumbnail.vue';
import Blocks from './interactions/InteractionContainer.vue';
import MessageToolbar from './MessageToolbar.vue';
import type { TurnBack } from './turn-back.ts';

/** A message with what belongs to it. Its text is drawn by the conversation it is in, into the slot */
const props = defineProps<{
  message: ShownMessage;
  threadId: IdOf;
  /** It is among the last ones, which can still be done something with */
  isTail?: boolean;
}>();

const emit = defineEmits<{ 'open-picture': [src: string]; resend: []; 'turn-back': [how: TurnBack] }>();

/** The height a message of the user's is cut at, in pixels */
const MOST = 200;

/** The agent's work stands before what it says of it */
const WORK = new Set(['tool-activity', 'thinking']);

const isUser = computed(() => props.message.sender === 'user');
const isMarker = computed(() => props.message.sender === 'marker');
const files = computed(() => props.message.references?.files ?? []);
const images = computed(() => props.message.references?.images ?? []);
const before = computed(() => (props.message.blocks ?? []).filter(({ type }) => WORK.has(type)));
const after = computed(() => (props.message.blocks ?? []).filter(({ type }) => !WORK.has(type)));

/** Whether the user opened what is folded or cut short */
const isOpen = ref(false);
/** A question that was answered is one line, which says what the answer was */
const isFolded = computed(() => !!props.message.autoHide && !!props.message.asideText && !isOpen.value);
const aside = computed(() => {
  const [outcome, ...context] = (props.message.asideText ?? '').split(' — ');
  return { outcome, context: context.join(' — ') };
});

const content = useTemplateRef('content');
const isLong = ref(false);
const isCut = computed(() => isLong.value && !isOpen.value);
// What is measured is what the message holds, whose height stays as it is when the message is cut
watch(
  [content, isUser],
  ([element, isMeasured], _before, onCleanup) => {
    if (!element || !isMeasured) return;
    const observer = new ResizeObserver(([entry]) => {
      isLong.value = Math.round(entry.borderBoxSize[0].blockSize) > MOST;
    });
    observer.observe(element, { box: 'border-box' });
    onCleanup(() => observer.disconnect());
  },
  { flush: 'post' },
);
</script>

<style scoped>
.arriving {
  animation: arrive 0.3s ease-out;
}
@keyframes arrive {
  from {
    opacity: 0;
    transform: translateY(10px);
  }
}
</style>
