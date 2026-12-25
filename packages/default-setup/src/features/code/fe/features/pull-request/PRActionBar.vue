<template>
  <div v-if="pr && selected" class="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-line px-3 py-2">
    <template v-if="pr.state === 'OPEN'">
      <MergeButton :pr="pr" />
      <Button
        size="sm"
        :icon="FilePen"
        :loading="selected.pending.setDraft"
        :title="pr.isDraft ? 'Mark as ready for review' : 'Convert to draft'"
        @click="send({ type: 'pr.TOGGLE_DRAFT' })"
        >{{ pr.isDraft ? 'Ready' : 'Draft' }}</Button
      >
      <Button
        v-if="!isCheckedOut"
        size="sm"
        :icon="GitBranch"
        :loading="selected.pending.checkout"
        title="Check out this pull request's branch"
        data-testid="pr-checkout"
        @click="send({ type: 'pr.CHECKOUT' })"
        >Check out</Button
      >
      <Button
        variant="ghost"
        tone="danger"
        size="sm"
        :icon="CircleX"
        :loading="selected.pending.close"
        title="Close pull request"
        class="ml-auto"
        @click="send({ type: 'pr.CLOSE' })"
        >Close</Button
      >
    </template>
    <template v-else>
      <Button
        size="sm"
        :icon="GitBranch"
        :loading="selected.pending.checkoutBase"
        title="Check out the base branch and pull"
        @click="send({ type: 'pr.CHECKOUT_BASE' })"
        >Check out base branch</Button
      >
      <Button
        v-if="isBranchDeletable(pr)"
        variant="ghost"
        tone="danger"
        size="sm"
        :icon="Trash2"
        :loading="selected.pending.deleteBranch"
        class="ml-auto"
        @click="send({ type: 'pr.DELETE_BRANCH' })"
        >Delete branch…</Button
      >
    </template>
  </div>
</template>

<script setup lang="ts">
import { CircleX, FilePen, GitBranch, Trash2 } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import MergeButton from './MergeButton.vue';
import { isBranchDeletable } from './state.ts';
import { usePullRequest } from './usePullRequest.ts';

/** What can be done with the pull request shown, as it stands */
const { selected, pr, isCheckedOut, send } = usePullRequest();
</script>
