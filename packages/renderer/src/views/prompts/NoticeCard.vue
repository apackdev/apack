<template>
  <div
    class="pointer-events-auto flex items-start gap-2.5 rounded-lg border border-line-strong bg-overlay py-2.5 pl-3 pr-2 text-fg shadow-popover"
  >
    <component :is="ICONS[notice.kind]" :size="16" class="mt-px shrink-0" :class="COLORS[notice.kind]" aria-hidden="true" />
    <div class="min-w-0 flex-1">
      <p class="break-words text-sm font-medium"><span v-if="notice.kind === 'error'" class="sr-only">Error: </span>{{ notice.title }}</p>
      <p v-if="notice.text" class="mt-0.5 max-h-32 overflow-y-auto whitespace-pre-line break-words text-xs text-fg-muted">{{
        notice.text
      }}</p>
      <Button v-if="notice.action" size="sm" class="mt-2" @click="act(notice.action)">{{ notice.action.label }}</Button>
    </div>
    <IconButton :icon="X" label="Dismiss" size="sm" class="-mt-0.5" @click="emit('dismiss')" />
  </div>
</template>

<script setup lang="ts">
import { watch } from 'vue';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-vue-next';
import type { Notice } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';

const ICONS = { info: Info, success: CircleCheck, warning: TriangleAlert, error: CircleAlert };
const COLORS = { info: 'text-info', success: 'text-success', warning: 'text-warning', error: 'text-danger' };
/** How long each stays, in milliseconds: what went wrong takes longer to read, and what can be done about it to choose */
const STAYS = { info: 5_000, success: 5_000, warning: 10_000, error: 10_000 };

const props = defineProps<{
  notice: Notice;
  /** Someone is reading or about to press: it stays until they are done */
  held: boolean;
}>();
const emit = defineEmits<{ dismiss: [] }>();

function act(action: NonNullable<Notice['action']>) {
  emit('dismiss');
  action.run();
}

let left = props.notice.action ? 10_000 : STAYS[props.notice.kind];
watch(
  () => props.held,
  (held, _before, onCleanup) => {
    if (held) return;
    const since = Date.now();
    const timer = setTimeout(() => emit('dismiss'), left);
    onCleanup(() => {
      clearTimeout(timer);
      left -= Date.now() - since;
    });
  },
  { immediate: true },
);
</script>
