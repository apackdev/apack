<template>
  <!-- Drawn over the page, since the chat cuts off what stands over its edge -->
  <Teleport to="body">
    <StateDot
      v-if="state && place && isVisible"
      :state="state"
      class="pointer-events-none !fixed z-panel !h-3 !w-3"
      :style="{ top: `${place.top}px`, left: `${place.left}px` }"
    />
  </Teleport>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useState } from '#generated/state-fe.ts';
import StateDot from '../components/StateDot.vue';
import { useThreadStates } from '../thread-states.ts';
import { useAnchorTracking } from './composables/useAnchorTracking.ts';

/** What goes on in the thread that is open, at the corner of the box its messages are written in */
const props = defineProps<{ anchor?: HTMLElement | null }>();

const { child } = useState('threads');
const { state: activeChat } = useState(() => child('activeChat'));
const stateOf = useThreadStates();
const state = computed(() => {
  const thread = activeChat.value?.data.currentThread;
  return stateOf({ id: thread?.id ?? '', state: thread?.chatState ?? 'idle' });
});

const place = ref<{ top: number; left: number }>();
const { isVisible } = useAnchorTracking(
  () => props.anchor,
  (anchor) => {
    const { top, left } = anchor.getBoundingClientRect();
    // Asked with every frame, and drawn anew only when the box has moved
    if (place.value?.top !== top - 6 || place.value.left !== left - 6) place.value = { top: top - 6, left: left - 6 };
  },
  () => {
    place.value = undefined;
  },
);
</script>
