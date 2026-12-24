<template>
  <!-- Drawn over the page, since the chat cuts off what stands over its edge -->
  <Teleport to="body">
    <StateDot
      v-if="state && edge"
      :state="state"
      class="pointer-events-none !fixed z-panel !h-3 !w-3"
      :style="{ top: `${edge.top - 6}px`, left: `${edge.left - 6}px` }"
    />
  </Teleport>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useState } from '#generated/fe.ts';
import StateDot from '../components/StateDot.vue';
import { useThreadStates } from '../thread-states.ts';
import { useUpperEdge } from './composables/useUpperEdge.ts';

/** What goes on in the thread that is open, at the corner of the box its messages are written in */
const props = defineProps<{ anchor?: HTMLElement | null }>();

const { child } = useState('threads');
const { state: activeChat } = useState(() => child('activeChat'));
const stateOf = useThreadStates();
const state = computed(() => stateOf(activeChat.value?.data.currentThread.chatState ?? 'idle'));

const edge = useUpperEdge(() => props.anchor);
</script>
