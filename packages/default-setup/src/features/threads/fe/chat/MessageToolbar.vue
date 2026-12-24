<template>
  <div class="flex items-center overflow-hidden rounded-lg border border-line bg-raised shadow-popover">
    <span class="whitespace-nowrap border-r border-line px-3 py-1.5 text-xs text-fg-muted">
      {{ formatMessageTime(new Date(message.timestamp)) }}
    </span>
    <ContextMenu v-if="isUser && (isTail || !message.status)" :items="more" label="Revert" :disabled="!!message.status">
      <IconButton
        :icon="Undo2"
        :label="message.status ? 'Revert to input' : 'Revert (right-click for options)'"
        @click="emit('turn-back', 'revert')"
      />
    </ContextMenu>
    <IconButton v-if="message.status === 'queued'" :icon="X" label="Cancel queued message" @click="unqueue(message.id)" />
    <template v-else>
      <IconButton v-if="canFork" :icon="GitFork" label="Fork conversation" :loading="isForking" @click="forkHere" />
      <IconButton v-if="canFold" :icon="ChevronsUpDown" label="Collapse" @click="emit('fold')" />
      <CopyButton :text="message.text" label="Copy message text" size="md" />
      <IconButton v-if="isTail && message.status === 'cancelled'" :icon="RotateCcw" label="Resend message" @click="emit('resend')" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronsUpDown, GitFork, RotateCcw, Undo2, X } from 'lucide-vue-next';
import ContextMenu from '@apackdev/ui/design/ContextMenu';
import CopyButton from '@apackdev/ui/design/CopyButton';
import IconButton from '@apackdev/ui/design/IconButton';
import type { IdOf } from '@apackdev/sdk/define';
import type { ShownMessage } from '../../be/types.ts';
import { fork, unqueue } from './chat-actions.ts';
import { formatMessageTime } from './message-time.ts';
import { TURN_BACK, type TurnBack } from './turn-back.ts';

/** When a message was said, and what can be done with it */
const props = defineProps<{
  message: ShownMessage;
  threadId: IdOf;
  /** It is among the last ones: one that no agent was given can still be sent, or be taken back into the input */
  isTail?: boolean;
  /** It was opened, and can be folded again */
  canFold?: boolean;
}>();

const emit = defineEmits<{ fold: []; resend: []; 'turn-back': [how: TurnBack] }>();

const isUser = computed(() => props.message.sender === 'user');
const canFork = computed(() => props.message.forkable !== false && !props.message.status);

const { label, icon } = TURN_BACK.restore;
const more = [{ label, icon, run: () => emit('turn-back', 'restore') }];

const isForking = ref(false);
async function forkHere() {
  isForking.value = true;
  await fork(props.threadId, props.message.id);
  isForking.value = false;
}
</script>
