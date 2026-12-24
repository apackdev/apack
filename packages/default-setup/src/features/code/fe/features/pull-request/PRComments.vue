<template>
  <section v-if="open && said" class="space-y-3 border-t border-line p-3" aria-label="Comments">
    <Segmented
      label="Comments"
      hide-label
      size="sm"
      :model-value="open.data.commentTab"
      :options="[
        { value: 'discussion', label: counted('Discussion', comments.length), icon: MessageSquare },
        { value: 'reviews', label: counted('Reviews', said.threads.length), icon: Code },
      ]"
      @update:model-value="send({ type: 'pr.SET_COMMENT_TAB', tab: $event })"
    />
    <template v-if="open.data.commentTab === 'discussion'">
      <p v-if="comments.length === 0 && !isOpen" class="text-xs text-fg-subtle">No comments yet</p>
      <CommentCard
        v-for="{ comment, id } in comments"
        :key="comment.id"
        v-model:edit="drafts.edits[id]"
        class="rounded-md border border-line px-3 pb-2 pt-1"
        :author="comment.author.login"
        :created-at="comment.createdAt"
        :body="comment.body"
        :written="comment.rawBody"
        :is-own="comment.viewerDidAuthor && id > 0"
        @save="write({ ask: 'editComment', commentId: id, body: $event })"
        @delete="remove({ ask: 'deleteComment', commentId: id })"
      />
      <CommentForm
        v-if="isOpen"
        v-model="drafts.newComment"
        label="New comment"
        placeholder="Write a comment…"
        action="Comment"
        @submit="write({ ask: 'addComment', body: $event })"
      />
    </template>
    <template v-else>
      <p v-if="said.threads.length === 0" class="text-xs text-fg-subtle">No review comments</p>
      <ReviewThread v-for="thread in said.threads" :key="thread.id" :thread="thread" />
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Code, MessageSquare } from 'lucide-vue-next';
import Segmented from '@apackdev/ui/design/Segmented';
import { formatCount } from '@apackdev/ui/format';
import { getCommentDatabaseId } from './comment-id.ts';
import CommentCard from './CommentCard.vue';
import CommentForm from './CommentForm.vue';
import ReviewThread from './ReviewThread.vue';
import { useDiscussion } from './useDiscussion.ts';
import { usePullRequest } from './usePullRequest.ts';

/** What is said about the pull request shown: its comments, and the threads of its reviews */
const { open, pr, send } = usePullRequest();
const { said, drafts, write, remove } = useDiscussion();

const isOpen = computed(() => pr.value?.state === 'OPEN');
/** Each with its number at GitHub, as those of a review have it: 0 while GitHub has not given it one */
const comments = computed(() => (said.value?.comments ?? []).map((comment) => ({ comment, id: getCommentDatabaseId(comment) ?? 0 })));
const counted = (name: string, count: number) => (count > 0 ? `${name} (${formatCount(count)})` : name);
</script>
