<template>
  <Dialog
    v-if="open?.kind === 'confirm'"
    :key="open.key"
    open
    role="alertdialog"
    size="sm"
    :title="open.title"
    :description="open.text"
    :action="open.action"
    :danger="open.danger"
    @submit="open.settle(true)"
    @update:open="open.settle(false)"
    @close-auto-focus="giveFocusBack"
  >
    <template v-if="open.instead" #aside>
      <Button @click="doInstead(open)">{{ open.instead.label }}</Button>
    </template>
  </Dialog>
  <QuestionDialog v-else-if="open" :key="open.key" :question="open" @close-auto-focus="giveFocusBack" />

  <!-- A press here isn't one beside the dialog or the menu that is open, and leaves the focus where the person is writing -->
  <div
    ref="corner"
    role="presentation"
    class="pointer-events-none fixed bottom-4 right-4 z-toast w-[360px] max-w-[calc(100vw-32px)]"
    @pointerdown.stop
    @mousedown.prevent
    @mouseenter="isPointed = true"
    @mouseleave="isPointed = false"
    @focusin="isFocused = true"
    @focusout="isFocused = false"
  >
    <TransitionGroup name="notice" tag="section" aria-label="Notifications" aria-live="polite" class="flex flex-col gap-2">
      <NoticeCard
        v-for="shown in windowPrompts.notices"
        :key="shown.key"
        :notice="shown"
        :held="covered || isPointed || isFocused"
        @dismiss="windowPrompts.dismiss(shown)"
      />
    </TransitionGroup>
  </div>
</template>

<script setup lang="ts">
// Draws what `notify`, `confirm` and `ask` (`@apackdev/sdk/fe`) say and ask in this window, a popout's included
import { onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { _setNoticesCorner } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import Dialog from '@apackdev/ui/design/Dialog';
import { windowPrompts, type AskedPrompt } from '@/runtime/prompts';
import NoticeCard from './NoticeCard.vue';
import QuestionDialog from './QuestionDialog.vue';

const props = defineProps<{
  /** Something is drawn over every dialog. What is asked then waits for it to go, and a notice stays until it was seen */
  covered?: boolean;
}>();

/** What is asked now. Open already when the window is covered, it stays, with what is written in it */
const open = shallowRef<AskedPrompt>();
watch(
  [() => windowPrompts.asked[0], () => props.covered],
  ([first]) => {
    if (open.value !== first) open.value = props.covered ? undefined : first;
  },
  { immediate: true, flush: 'sync' },
);

function doInstead({ settle, instead }: Extract<AskedPrompt, { kind: 'confirm' }>) {
  settle(false);
  instead?.run();
}

const isPointed = ref(false);
const isFocused = ref(false);

const corner = useTemplateRef('corner');
/** Above the notices, as between two of them */
const GAP = 8;
const sizes = new ResizeObserver(() => {
  if (!corner.value) return;
  const { left, top, height } = corner.value.getBoundingClientRect();
  _setNoticesCorner(height > 0 ? { width: innerWidth - left, height: innerHeight - top + GAP } : undefined);
});
onMounted(() => corner.value && sizes.observe(corner.value));
onBeforeUnmount(() => {
  sizes.disconnect();
  _setNoticesCorner(undefined);
});

/** Where the person was when the first of these was asked. A later one opens when that dialog is gone, and with it the focus */
let before: Element | null = null;
watch(
  open,
  (_now, last) => {
    if (!last) before = document.activeElement;
  },
  { flush: 'sync' },
);

function giveFocusBack(event: Event) {
  event.preventDefault();
  if (!open.value && before instanceof HTMLElement) before.focus();
}
</script>

<style scoped>
.notice-enter-active,
.notice-leave-active,
.notice-move {
  transition:
    opacity 200ms ease,
    transform 200ms ease;
}

.notice-enter-from,
.notice-leave-to {
  opacity: 0;
  transform: translateY(8px);
}

@media (prefers-reduced-motion: reduce) {
  .notice-enter-active,
  .notice-leave-active,
  .notice-move {
    transition: none;
  }
}
</style>
