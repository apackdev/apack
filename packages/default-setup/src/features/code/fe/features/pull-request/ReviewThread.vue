<template>
  <section class="overflow-hidden rounded-md border border-line" :aria-label="`Review comments on ${thread.path}`">
    <Tooltip :text="thread.path" side="right" repeats>
      <RowButton :aria-expanded="isOpen" @click="isOpen = !isOpen">
        <template #icon>
          <ChevronRight :size="12" class="shrink-0 transition-transform duration-fast" :class="isOpen && 'rotate-90'" aria-hidden="true" />
        </template>
        <!-- Cut at its start, its last names being what tells it from another -->
        <span dir="rtl" class="block truncate text-left text-fg"><span dir="ltr">{{ thread.path }}</span></span>
        <span class="block truncate text-xs text-fg-subtle">{{ place }}</span>
        <template #after>
          <Badge :tone="thread.isResolved ? 'success' : 'warning'">{{ thread.isResolved ? 'Resolved' : 'Unresolved' }}</Badge>
        </template>
      </RowButton>
    </Tooltip>
    <div v-if="isOpen" class="border-t border-line">
      <pre v-if="hunk.length > 0" class="overflow-x-auto border-b border-line bg-sunken py-1.5 font-mono text-xs"><span
        v-for="(line, index) in hunk"
        :key="index"
        class="block w-fit min-w-full px-3"
        :class="colorOf(line)"
      >{{ line }}</span></pre>
      <div class="space-y-3 p-3">
        <CommentCard
          v-for="comment in thread.comments"
          :key="comment.id"
          v-model:edit="drafts.reviewEdits[comment.databaseId]"
          :author="comment.author.login"
          :created-at="comment.createdAt"
          :body="comment.body"
          :is-own="comment.viewerDidAuthor && comment.databaseId > 0"
          @save="write({ ask: 'editReviewComment', commentId: comment.databaseId, body: $event })"
          @delete="remove({ ask: 'deleteReviewComment', commentId: comment.databaseId })"
        />
        <CommentForm
          v-if="reply !== undefined"
          v-model="reply"
          label="Reply"
          placeholder="Reply…"
          action="Reply"
          cancellable
          @submit="write({ ask: 'replyToThread', threadId: thread.id, body: $event })"
          @cancel="reply = undefined"
        />
        <div class="flex gap-1.5">
          <Button v-if="reply === undefined" size="sm" :icon="ReplyIcon" @click="reply = ''">Reply</Button>
          <Button
            size="sm"
            :icon="thread.isResolved ? CircleDashed : CircleCheck"
            :loading="isAnswerAwaited"
            class="ml-auto"
            @click="resolve(!thread.isResolved)"
            >{{ thread.isResolved ? 'Unresolve' : 'Resolve' }}</Button
          >
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronRight, CircleCheck, CircleDashed, Reply as ReplyIcon } from 'lucide-vue-next';
import Badge from '@apackdev/ui/design/Badge';
import Button from '@apackdev/ui/design/Button';
import RowButton from '@apackdev/ui/design/RowButton';
import Tooltip from '@apackdev/ui/design/Tooltip';
import CommentCard from './CommentCard.vue';
import CommentForm from './CommentForm.vue';
import type { HeldThread } from './discussion.ts';
import { useDiscussion } from './useDiscussion.ts';

/** What a reviewer said of a place in a file, with the lines it is about and what was answered */
const { thread } = defineProps<{ thread: HeldThread }>();

const { drafts, writes, write, remove } = useDiscussion();

/** What is being answered, while something is */
const reply = computed({
  get: () => drafts.value.replies[thread.id],
  set: (text) => (drafts.value.replies[thread.id] = text),
});

/** What is being written in it is there to be gone on with */
const isOpen = ref(
  reply.value !== undefined || thread.comments.some(({ databaseId }) => drafts.value.reviewEdits[databaseId] !== undefined),
);

const isAnswerAwaited = computed(() => writes.value.some((one) => one.ask === 'resolveThread' && one.threadId === thread.id));
function resolve(isResolved: boolean) {
  if (isResolved) isOpen.value = false;
  write({ ask: 'resolveThread', threadId: thread.id, isResolved });
}

const place = computed(() => {
  const { subjectType, startLine, originalStartLine, line, originalLine } = thread;
  const last = line ?? originalLine;
  if (subjectType === 'FILE' || !last) return 'Whole file';
  const first = startLine ?? originalStartLine;
  return first && first !== last ? `Lines ${first} to ${last}` : `Line ${last}`;
});

const hunk = computed(() => {
  const lines = thread.diffHunk || thread.comments.find(({ diffHunk }) => diffHunk)?.diffHunk;
  return lines ? lines.split('\n') : [];
});
function colorOf(line: string): string {
  if (line.startsWith('@@')) return 'text-info';
  if (line.startsWith('+') && !line.startsWith('+++')) return 'bg-success/10 text-success';
  if (line.startsWith('-') && !line.startsWith('---')) return 'bg-danger/10 text-danger';
  return 'text-fg-muted';
}
</script>
