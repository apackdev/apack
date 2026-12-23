<template>
  <Popover label="Needs you" side="right" align="end" content-class="w-96">
    <template #trigger>
      <IconButton :icon="Bell" :label="says" size="lg" side="right">
        <span
          v-if="waiting > 0"
          class="absolute right-0 top-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-warning px-1 text-xs font-semibold text-fg-on-accent"
          aria-hidden="true"
          >{{ waiting > 99 ? '99+' : waiting }}</span
        >
        <span v-else-if="items.length > 0" class="absolute right-1.5 top-1.5 h-2 w-2 rounded-full" :class="ended" aria-hidden="true" />
      </IconButton>
    </template>
    <template #default="{ close }">
      <div class="flex h-10 shrink-0 items-center gap-2 border-b border-line px-4 text-sm">
        <h2 class="flex-1 font-medium">Needs you</h2>
        <template v-if="nextShortcut && items.length > 0">
          <span class="text-fg-muted">Go to the next</span>
          <Kbd :shortcut="nextShortcut" />
        </template>
      </div>
      <AttentionList :items="items" @open="(key) => close(() => emit('open', key))" />
    </template>
  </Popover>
</template>

<script setup lang="ts">
// The count of what waits for the person, always in sight, and the list it is of
import { computed } from 'vue';
import { Bell } from 'lucide-vue-next';
import { isWaiting, type WindowAttention } from '@apackdev/host/fe';
import type { Shortcut } from '@apackdev/sdk/utils/pure';
import IconButton from '@apackdev/ui/design/IconButton';
import Kbd from '@apackdev/ui/design/Kbd';
import Popover from '@apackdev/ui/design/Popover';
import AttentionList from './AttentionList.vue';

const props = defineProps<{
  /** In the order a person goes through them */
  items: readonly WindowAttention[];
  /** The keys that go to the next one */
  nextShortcut?: Shortcut;
}>();

const emit = defineEmits<{ open: [key: string] }>();

const waiting = computed(() => props.items.filter(isWaiting).length);
const ended = computed(() => (props.items.some(({ reason }) => reason === 'error') ? 'bg-danger' : 'bg-success'));

/** The count is the first thing it says, since that is what one looks at it for */
const says = computed(() => {
  if (waiting.value > 0) return `Needs you: ${waiting.value} waiting`;
  return props.items.length > 0 ? `Needs you: nothing is waiting, ${props.items.length} to look at` : 'Needs you: nothing';
});
</script>
