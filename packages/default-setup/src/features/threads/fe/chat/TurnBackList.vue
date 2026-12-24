<template>
  <SuggestionList
    v-if="!chosen"
    :editor="editor"
    :at="TEXT_START"
    :items="earlier"
    :start="last"
    label="Messages to go back to"
    none="No messages to go back to"
    @choose="choose"
    @close="emit('close')"
  />
  <SuggestionList
    v-else
    :editor="editor"
    :at="TEXT_START"
    :items="WAYS"
    :heading="chosen.label"
    label="How to go back"
    none=""
    @choose="go"
    @back="chosen = undefined"
    @close="emit('close')"
  />
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import type { Editor } from '@tiptap/core';
import SuggestionList, { type Suggestion } from '@apackdev/ui/components/tiptap/SuggestionList';
import { formatTime } from '@apackdev/ui/format';
import type { ShownMessage } from '../../be/types.ts';
import { inOneLine } from '../../one-line.ts';
import { TURN_BACK, type TurnBack } from './turn-back.ts';

/** The user's last messages, to go back to one of them. The keys are those of the text it stands beside, which is empty */
const props = defineProps<{ editor: Editor; messages: readonly ShownMessage[] }>();
const emit = defineEmits<{ 'turn-back': [message: ShownMessage, how: TurnBack]; close: [] }>();

const TEXT_START = 1;
/** How many of them it lists */
const MOST = 25;

interface Earlier extends Suggestion {
  message: ShownMessage;
}

/** Those an agent was given or is to be given, in the order they were said */
const earlier = computed((): Earlier[] =>
  props.messages
    .filter(({ sender, status }) => sender === 'user' && status !== 'cancelled')
    .slice(-MOST)
    .map((message) => ({
      id: message.id,
      label: inOneLine(message.text) || '(no text)',
      detail: formatTime(message.timestamp),
      message,
    })),
);
/** The one that is marked: the newest, or the one it was come back from */
const last = ref(earlier.value.at(-1)?.id);

const chosen = shallowRef<Earlier>();
function choose(item: Earlier) {
  last.value = item.id;
  chosen.value = item;
}

const WAYS = (Object.keys(TURN_BACK) as TurnBack[]).map((id) => ({ id, label: TURN_BACK[id].label, icon: TURN_BACK[id].icon }));

function go({ id }: { id: TurnBack }) {
  emit('turn-back', chosen.value!.message, id);
}

/** The keys that lead back, taken before the list has them: it would take Shift+Tab for the way that is marked */
function onKeydown(event: KeyboardEvent) {
  const leadsBack = event.key === 'ArrowLeft' || event.key === 'Backspace' || (event.key === 'Tab' && event.shiftKey);
  if (!chosen.value || !leadsBack) return;
  event.preventDefault();
  event.stopPropagation();
  chosen.value = undefined;
}
onMounted(() => document.addEventListener('keydown', onKeydown, true));
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown, true));
</script>
