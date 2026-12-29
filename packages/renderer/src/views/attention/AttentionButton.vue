<template>
  <Popover label="Needs you" side="right" content-class="w-96">
    <template #trigger>
      <IconButton :icon="Bell" :label="says" size="lg" side="right" style="anchor-name: --toolbar-attention">
        <span
          v-if="waiting > 0"
          class="absolute right-0 top-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-warning px-1 text-xs font-semibold text-fg-on-accent"
          aria-hidden="true"
          >{{ waiting > 99 ? '99+' : waiting }}</span
        >
        <span
          v-else-if="items.length > 0 || problems.length > 0"
          class="absolute right-1.5 top-1.5 h-2 w-2 rounded-full"
          :class="hasFailed ? 'bg-danger' : 'bg-success'"
          aria-hidden="true"
        />
      </IconButton>
    </template>
    <template #default="{ close }">
      <div class="flex h-10 shrink-0 items-center gap-2 border-b border-line px-4 text-sm">
        <h2 class="flex-1 font-medium">Needs you</h2>
        <template v-if="nextShortcut && items.length > 0">
          <span class="text-fg-muted">Go to next</span>
          <Kbd :shortcut="nextShortcut" />
        </template>
      </div>
      <AttentionList v-if="items.length > 0" :items="items" @open="(key) => close(() => emit('open', key))" />
      <EmptyState
        v-else-if="problems.length === 0"
        title="Nothing needs you"
        text="Anything that's waiting for you, failed or finished shows up here."
      />
      <ul v-if="problems.length > 0" class="shrink-0 border-line px-4 py-2 text-sm text-fg-muted" :class="{ 'border-t': items.length > 0 }">
        <li v-for="problem in problems" :key="problem" class="break-words">{{ problem }}</li>
      </ul>
    </template>
  </Popover>
</template>

<script setup lang="ts">
// The count of what waits for the person, always in sight, and the list it is of
import { computed } from 'vue';
import { Bell } from 'lucide-vue-next';
import { isWaiting, type WindowAttention } from '@apackdev/host/fe';
import type { Shortcut } from '@apackdev/sdk/utils/pure';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import Kbd from '@apackdev/ui/design/Kbd';
import Popover from '@apackdev/ui/design/Popover';
import { formatCount } from '@apackdev/ui/format';
import AttentionList from './AttentionList.vue';

const props = defineProps<{
  /** In the order a person goes through them */
  items: readonly WindowAttention[];
  /** What keeps a feature from listing any, in words for the person */
  problems: readonly string[];
  /** The keys that go to the next one */
  nextShortcut?: Shortcut;
}>();

const emit = defineEmits<{ open: [key: string] }>();

const waiting = computed(() => props.items.filter(isWaiting).length);
const hasFailed = computed(() => props.problems.length > 0 || props.items.some(({ reason }) => reason === 'error'));

/** The count is the first thing it says, since that is what one looks at it for */
const says = computed(() => {
  const others = props.items.length > 0 ? `${props.items.length} new` : 'nothing';
  const listed = waiting.value > 0 ? `${waiting.value} waiting` : others;
  return `Needs you: ${[listed, ...(props.problems.length > 0 ? [formatCount(props.problems.length, 'problem')] : [])].join(', ')}`;
});
</script>
