<template>
  <div class="flex shrink-0 items-center gap-1 border-b border-line px-2 py-1.5">
    <Popover v-model:open="isPicking" label="Branches" content-class="w-80">
      <template #trigger>
        <Button
          variant="outline"
          size="sm"
          :icon="GitBranch"
          :loading="isMoving"
          :aria-label="branch ? `Branch: ${branch}` : undefined"
          class="min-w-0 flex-1 !shrink !justify-start"
        >
          <span class="min-w-0 flex-1 truncate text-left">{{ said }}</span>
          <ChevronDown :size="12" class="shrink-0 text-fg-subtle" aria-hidden="true" />
        </Button>
      </template>
      <template #default="{ close }">
        <BranchPicker
          v-model:typed="typed"
          @check-out="close(() => checkOut($event))"
          @start="(kind, target) => close(() => send({ type: 'START_OPERATION', kind, target }))"
          @rename="close(() => rename($event))"
          @push-tag="close(() => pushTag($event))"
          @delete-tag="close(() => deleteTag($event))"
        />
      </template>
    </Popover>
    <IconButton :icon="GitBranchPlus" label="New branch…" size="sm" @click="create" />
    <IconButton
      :icon="toSync?.type === 'PUSH' ? ArrowUpFromLine : ArrowDownToLine"
      :label="syncLabel"
      :loading="remotes?.pending.push || remotes?.pending.pull"
      :disabled="!status?.hasUpstream || Boolean(status.operation)"
      size="sm"
      @click="send(toSync ?? { type: 'PULL', commits: 0 })"
    >
      <span
        v-if="toSync?.commits"
        class="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-0.5 text-2xs font-semibold leading-none text-fg-on-accent"
        :class="toSync.type === 'PUSH' ? 'bg-success' : 'bg-info'"
        aria-hidden="true"
        >{{ toSync.commits }}</span
      >
    </IconButton>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ArrowDownToLine, ArrowUpFromLine, ChevronDown, GitBranch, GitBranchPlus } from 'lucide-vue-next';
import { ask } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import Popover from '@apackdev/ui/design/Popover';
import { formatCount } from '@apackdev/ui/format';
import { useState } from '#generated/fe.ts';
import BranchPicker from './BranchPicker.vue';
import { confirmWrite } from './confirmations.ts';
import { foretell } from './remotes.ts';
import { DETACHED, useCommit } from './useCommit.ts';

/** The branch that is checked out, the way to another, and what there is to push or to pull */
const { status, isDetached, whyNot, toSync, progressOf, whenAnswered, part } = useCommit();
const { state: remotes, send } = useState(() => part('remotes'));

const branch = computed(() => (isDetached.value ? undefined : status.value?.branch));

const isMoving = computed(() => remotes.value?.pending.checkout || remotes.value?.pending.createBranch);
const said = computed(() => {
  if (remotes.value?.pending.checkout) return `Checking out${progressOf('checkout')}`;
  return isDetached.value ? DETACHED : branch.value || 'Choose a branch…';
});

const isPicking = ref(false);
/** The name typed over the branches, which is still there to be corrected where git found none of it */
const typed = ref('');
watch(branch, () => {
  typed.value = '';
});

function checkOut(name: string) {
  if (name === branch.value) typed.value = '';
  else send({ type: 'CHECKOUT', branch: name });
}

const create = () =>
  whenAnswered(ask({ title: 'New branch', label: 'Name', action: 'Create branch' }), (name) =>
    send({ type: 'CREATE_BRANCH', branch: name }),
  );

const rename = (name: string) =>
  whenAnswered(ask({ title: `Rename ${name}`, label: 'Name', value: name, action: 'Rename branch' }), (to) => {
    if (to !== name) send({ type: 'RENAME_BRANCH', name, to });
  });

const pushTag = (name: string) =>
  whenAnswered(
    confirmWrite(
      `Push tag ${name}?`,
      'Everyone with access to the remote will be able to see it.',
      'Push tag',
      'You can delete the tag from the remote later.',
    ),
    () => send({ type: 'PUSH_TAG', name }),
  );

const deleteTag = (name: string) =>
  whenAnswered(
    confirmWrite(`Delete tag ${name}?`, 'Only the local tag is deleted. If it was pushed, it stays on the remote.', 'Delete tag'),
    () => send({ type: 'DELETE_TAG', name }),
  );

/** What the button does, or why git can't do it now. With nothing to do it asks the remote for news, which is a pull */
const syncLabel = computed(() => {
  const { type, commits } = toSync.value ?? { type: 'PULL', commits: 0 };
  const why = type === 'PUSH' ? whyNot.value.push : whyNot.value.pull;
  if (why) return why;
  if (type === 'PUSH') return `Push (${formatCount(commits ?? 0, 'commit')})`;
  if (!commits) return 'Pull';
  const foretold = foretell(status.value?.pullPreview);
  const pull = `Pull (${formatCount(commits, 'commit')} behind)`;
  return foretold ? `${pull}: ${foretold}` : pull;
});
</script>
