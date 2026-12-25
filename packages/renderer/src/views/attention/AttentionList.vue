<template>
  <ul ref="list" class="min-h-0 overflow-y-auto p-1.5">
    <li v-for="item in items" :key="item.key">
      <RowButton
        :aria-label="[item.title, describeAttention(item), formatRelativeTime(item.since, now)].filter(Boolean).join(', ')"
        @click="emit('open', item.key)"
        @keydown="onKey"
      >
        <template #icon>
          <component :is="REASONS[item.reason].icon" :size="16" class="shrink-0" :class="REASONS[item.reason].tone" aria-hidden="true" />
        </template>
        <span class="block truncate text-base font-medium text-fg" :title="item.title">{{ item.title }}</span>
        <span class="line-clamp-2 whitespace-normal break-words">{{ describeAttention(item) }}</span>
        <template #after>{{ formatRelativeTime(item.since, now) }}</template>
      </RowButton>
    </li>
  </ul>
</template>

<script setup lang="ts">
// What needs the person, one row each, in the order they are gone through. What a title and a detail say is a program's
// word as often as not, so both are drawn as the plain text they are.
import { useTemplateRef } from 'vue';
import { describeAttention, type WindowAttention } from '@apackdev/host/fe';
import { useNow } from '@apackdev/ui/composables/useNow';
import RowButton from '@apackdev/ui/design/RowButton';
import { formatRelativeTime } from '@apackdev/ui/format';
import { REASONS } from './reasons.ts';

defineProps<{ items: readonly WindowAttention[] }>();

const emit = defineEmits<{ open: [key: string] }>();

const now = useNow();
const list = useTemplateRef('list');

function onKey(event: KeyboardEvent) {
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
  if (!step) return;
  event.preventDefault();
  const rows = [...list.value!.querySelectorAll('button')];
  rows.at((rows.indexOf(event.currentTarget as HTMLButtonElement) + step) % rows.length)?.focus();
}
</script>
