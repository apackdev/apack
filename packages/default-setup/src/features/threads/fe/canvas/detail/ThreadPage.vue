<template>
  <ThreadEditor
    v-if="form.fields && thread.data"
    v-model:topic="form.fields.topic"
    v-model:status="form.fields.status"
    v-model:instructions="form.fields.instructions"
    v-model:tags="form.fields.tags"
    back-label="All threads"
    :images-of="threadId"
    :failure="form.failure?.message"
    @named="putNameBack"
    @back="send({ type: 'VIEW_LIST' })"
  >
    <template #actions>
      <Button variant="ghost" size="sm" :icon="MessageSquare" @click="openChat(threadId)">Open chat</Button>
      <Menu :items="entries" align="end"><IconButton :icon="Ellipsis" label="More actions" size="sm" /></Menu>
    </template>
    <template #notices><LoadState :of="thread" what="the thread" /></template>
    <LinkedThreads :links="thread.data.linkedThreads ?? []" :of="threadId" :refusal="refusal" @change="link" />
    <ThreadMessages :ids="thread.data.messageIds" />
    <dl class="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-line pt-3 text-xs text-fg-subtle">
      <div v-for="[label, value] in about" :key="label" class="flex items-center gap-1.5">
        <dt>{{ label }}</dt>
        <dd class="text-fg-muted">{{ value }}</dd>
      </div>
      <div class="flex items-center gap-1.5">
        <dt>ID</dt>
        <dd class="flex items-center gap-1 font-mono text-fg-muted"
          >{{ threadId }}<CopyButton :text="threadId" label="Copy ID" size="sm"
        /></dd>
      </div>
    </dl>
  </ThreadEditor>
  <LoadState v-else-if="thread.data === undefined" :of="thread" what="the thread" />
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Ellipsis, MessageSquare } from 'lucide-vue-next';
import { within } from '@apackdev/state';
import { useDraft } from '@apackdev/sdk/fe';
import { useDebounce } from '@apackdev/ui/composables/useDebounce';
import Button from '@apackdev/ui/design/Button';
import CopyButton from '@apackdev/ui/design/CopyButton';
import IconButton from '@apackdev/ui/design/IconButton';
import LoadState from '@apackdev/ui/design/LoadState';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';
import { formatDateTime } from '@apackdev/ui/format';
import type { ThreadLink } from '#features/threads/be/types.ts';
import type { ThreadRow } from '#features/threads/be/thread-list.ts';
import { useFeature, useSettings, useState } from '#generated/fe.ts';
import { change } from '../../thread-actions.ts';
import { threadMenu } from '../../thread-menu.ts';
import LinkedThreads from './LinkedThreads.vue';
import ThreadEditor from './ThreadEditor.vue';
import ThreadMessages from './ThreadMessages.vue';

/** A thread's own page. What is changed in it is saved as it is written */
const props = defineProps<{ threadId: ThreadRow['id'] }>();

const { state: threads, send } = useState('threads');
const { value: settings } = useSettings('threads');
const thread = useFeature('threads').view.detail(() => ({ id: props.threadId }));

const form = useDraft(() => {
  if (!thread.data) return undefined;
  const { id, topic = '', instructions = '', status = '', tags = [] } = thread.data;
  return { id, topic, instructions, status, tags };
});

/** Saves what was changed. A thread is never without a name, so an empty one waits to be written, or to be left */
function keep() {
  if (form.dirty && form.fields?.topic.trim()) void form.save((changes) => change(props.threadId, changes));
}
const { debounced } = useDebounce(keep, 300);
watch(
  () => form.dirty && { ...form.fields },
  (changed) => changed && debounced(),
);
function putNameBack() {
  if (form.fields && !form.fields.topic.trim()) form.fields.topic = thread.data?.topic ?? '';
}
onBeforeUnmount(() => {
  putNameBack();
  keep();
});

const refusal = ref<string>();
async function link(linkedThreads: ThreadLink[]) {
  const linked = await change(props.threadId, { linkedThreads });
  refusal.value = linked.ok ? undefined : linked.failure.message;
}

const openChat = (threadId: string) => send({ type: 'OPEN_THREAD_CHAT', threadId });
const row = computed(() => (within(threads.value, 'view') ? threads.value.data.viewed : undefined));
const entries = (): MenuItem[] => (row.value ? threadMenu([row.value], settings.value, { isOwnPage: true }) : []);

const about = computed(() => {
  const { shortCode, timestamp, lastMessageTimestamp } = thread.data ?? {};
  return [
    ['Short code', shortCode ?? ''],
    ['Created', formatDateTime(timestamp)],
    ['Last message', formatDateTime(lastMessageTimestamp ?? timestamp)],
  ] as const;
});
</script>
