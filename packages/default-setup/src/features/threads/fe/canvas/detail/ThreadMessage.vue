<template>
  <Disclosure v-if="message.data" :label="firstLine">
    <template #about>
      <span class="hidden shrink-0 @lg:inline">{{ message.data.sender === 'user' ? 'You' : 'Agent' }}</span>
      <time class="shrink-0 tabular-nums" :datetime="new Date(message.data.timestamp).toISOString()">
        {{ formatDateTime(message.data.timestamp) }}
      </time>
    </template>
    <div class="px-4 pb-3 pt-1"><TiptapEditor mode="viewer" :model-value="text" /></div>
  </Disclosure>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';
import Disclosure from '@apackdev/ui/design/Disclosure';
import { formatDateTime } from '@apackdev/ui/format';
import { useFeature } from '#generated/fe.ts';

/** One message of a thread: its first line, and all of it once it is opened */
const props = defineProps<{ id: string }>();

const message = useFeature('threads').view.message(() => ({ id: props.id }));
const text = computed(() => message.data?.text ?? '');
/** Without the marks of a heading, a quote, an item of a list, a link, code or what is bold */
const firstLine = computed(
  () =>
    text.value
      .split('\n')
      .find((line) => line.trim())
      ?.replace(/^\s*(#{1,6}|>|[-*])\s+/, '')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|`)(.+?)\1/g, '$2') ?? 'No text',
);
</script>
