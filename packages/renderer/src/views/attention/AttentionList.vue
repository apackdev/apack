<template>
  <EmptyState v-if="items.length === 0" title="Nothing needs you" text="What waits for you, has failed or is done is listed here." />
  <ul v-else ref="list" class="min-h-0 overflow-y-auto p-1.5">
    <li v-for="item in items" :key="item.key">
      <RowButton
        :aria-label="[item.title, about(item), formatRelativeTime(item.since)].join(', ')"
        @click="emit('open', item.key)"
        @keydown="onKey"
      >
        <template #icon>
          <component :is="REASONS[item.reason].icon" :size="16" class="shrink-0" :class="REASONS[item.reason].tone" aria-hidden="true" />
        </template>
        <span class="block truncate text-base font-medium text-fg" :title="item.title">{{ item.title }}</span>
        <span class="line-clamp-2 whitespace-normal break-words">{{ about(item) }}</span>
        <template #after>{{ formatRelativeTime(item.since) }}</template>
      </RowButton>
    </li>
  </ul>
</template>

<script setup lang="ts">
// What needs the person, one row each, in the order they are gone through. What a title and a detail say is a program's
// word as often as not, so both are drawn as the plain text they are.
import { useTemplateRef } from 'vue';
import type { WindowAttention } from '@apackdev/host/fe';
import EmptyState from '@apackdev/ui/design/EmptyState';
import RowButton from '@apackdev/ui/design/RowButton';
import { formatRelativeTime } from '@apackdev/ui/format';
import { REASONS } from './reasons';

defineProps<{ items: readonly WindowAttention[] }>();

const emit = defineEmits<{ open: [key: string] }>();

const list = useTemplateRef('list');

const about = ({ reason, detail }: WindowAttention) => [REASONS[reason].says, detail].filter(Boolean).join(': ');

function onKey(event: KeyboardEvent) {
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
  if (!step) return;
  event.preventDefault();
  const rows = [...list.value!.querySelectorAll('button')];
  rows.at((rows.indexOf(event.currentTarget as HTMLButtonElement) + step) % rows.length)?.focus();
}
</script>
