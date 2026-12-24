<template>
  <div v-if="isChecking || open?.data.access === 'ok'" class="flex shrink-0 items-center gap-1.5 border-b border-line px-2 py-1.5">
    <Button v-if="isChecking" variant="outline" size="sm" loading class="min-w-0 flex-1 !justify-start">Checking…</Button>
    <template v-else>
      <IconButton
        v-if="pr && !isCheckedOut"
        :icon="ArrowLeft"
        label="Back to current branch"
        size="sm"
        @click="send({ type: 'pr.BACK_TO_BRANCH' })"
      />
      <PRSelector />
      <Button v-if="pr" size="sm" title="Show the pull request" @click="send({ type: 'pr.VIEW_DETAILS' })">Details</Button>
      <template v-else-if="isOfBranch">
        <Button
          v-if="!status?.hasUpstream"
          variant="solid"
          tone="accent"
          size="sm"
          :loading="remotes?.pending.push"
          @click="sendRemotes({ type: 'PUSH', commits: null })"
          >Publish branch</Button
        >
        <Button v-else-if="hasNone" variant="solid" tone="success" size="sm" @click="send({ type: 'pr.NEW_PR' })">New pull request</Button>
      </template>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ArrowLeft } from 'lucide-vue-next';
import { within } from '@apackdev/state';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import { useState } from '#generated/fe.ts';
import PRSelector from './PRSelector.vue';
import { usePullRequest } from './usePullRequest.ts';

/** Which pull request is shown, the way to another, and what the branch that is checked out needs for one of its own */
const { open, selected, pr, status, branch, isCheckedOut, send } = usePullRequest();
const { child } = useState('code');
const { child: ofCommit } = useState(() => child('commit'));
const { state: remotes, send: sendRemotes } = useState(() => ofCommit('remotes'));

/** What the branch has is being asked, and what is shown stands or falls with that */
const isChecking = computed(
  () => open.value?.data.branchPR === undefined && Boolean(open.value?.pending.branchPR) && !selected.value?.data.isPicked,
);

/** The branch is one that a pull request can be of: not the one that others are merged into, and named by git */
const isOfBranch = computed(() => {
  const others = [open.value?.data.baseBranch, 'main', 'master', 'develop'];
  return Boolean(branch.value) && !others.includes(branch.value);
});
const hasNone = computed(() => Boolean(open.value && within(open.value, 'open.none')));
</script>
