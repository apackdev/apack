<template>
  <!-- While there is a failure it is what counts, and what these say may be of the moment before it -->
  <template v-if="commit && !commit.data.failure">
    <NoticeLine v-if="status && (!status.watching || status.watchSilent)" data-testid="watch-notice">
      {{ status.watching ? WATCH_IS_SILENT : 'Live updates are off for this repository.' }}
      It is read again when you return to this window or press Refresh.
    </NoticeLine>

    <NoticeLine v-if="status?.slowStatus" data-testid="slow-status">
      Reading this repository's status took {{ (status.slowStatus.ms / 1000).toFixed(1) }}s. Git can make it faster by
      {{ speedUps(status.slowStatus) }}, which is written to this repository's settings.
      <template #action>
        <Button size="sm" data-testid="speed-up-status" :loading="commit.pending.speedUp" @click="send({ type: 'commit.SPEED_UP_STATUS' })"
          >Turn on</Button
        >
      </template>
    </NoticeLine>

    <NoticeLine v-if="status?.fetchSuspended">
      Fetching by itself is off: the remote asked for a sign-in and nobody was there to give one. It starts again after a push or a pull
      that works, or when the fetch settings change.
      <template v-if="status.signIn" #below><SignInHelp :help="status.signIn" class="mt-1.5" /></template>
    </NoticeLine>
  </template>

  <!-- With several repositories under the folder the panel works in the one chosen -->
  <div
    v-if="commit && commit.data.repositories.length > 1"
    class="flex shrink-0 items-center gap-2 border-b border-line px-3 py-1.5 text-xs text-fg-muted"
    data-testid="repository-picker"
  >
    <span aria-hidden="true">Repository</span>
    <Select
      :model-value="commit.data.directory"
      :options="repositories"
      label="Repository"
      hide-label
      size="sm"
      class="min-w-0 flex-1"
      @update:model-value="send({ type: 'commit.SELECT_REPOSITORY', path: $event })"
    />
  </div>

  <template v-if="recovery && commit && !commit.data.failure">
    <NoticeLine v-if="recovery.data.lastUndoable" dismissible data-testid="write-undo" @dismiss="sendRecovery({ type: 'DISMISS_UNDO' })">
      Done: {{ recovery.data.lastUndoable.summary }}.
      <template #action>
        <Button size="sm" :loading="recovery.pending.undoLast" @click="sendRecovery({ type: 'UNDO_LAST' })">Undo</Button>
      </template>
    </NoticeLine>

    <NoticeLine
      v-if="recovery.data.lastDiscard"
      dismissible
      data-testid="discard-undo"
      @dismiss="sendRecovery({ type: 'DISMISS_DISCARD' })"
    >
      {{ discarded(recovery.data.lastDiscard) }}
      <template #action>
        <Button size="sm" :loading="recovery.pending.restoreDiscarded > 0" @click="sendRecovery({ type: 'UNDO_DISCARD' })">Undo</Button>
      </template>
    </NoticeLine>
    <NoticeLine
      v-else-if="recovery.data.discardLeft.length > 0"
      dismissible
      data-testid="discard-left"
      @dismiss="sendRecovery({ type: 'DISMISS_DISCARD' })"
      >{{ leftAlone(recovery.data.discardLeft) }}</NoticeLine
    >

    <NoticeLine v-if="status?.truncated">
      Too many changes to list them all. Showing the first {{ formatCount(commit.data.files.length) }}.
    </NoticeLine>
  </template>

  <!-- Git is in the middle of something, which ends when it is carried on with or given up -->
  <div v-if="status?.operation" class="shrink-0 border-b border-line bg-warning/10 px-3 py-2 text-xs" data-testid="repository-operation">
    <p role="status">
      <span class="block font-medium text-warning">{{ underWay(status.operation) }}</span>
      <span class="mt-0.5 block text-fg-muted">{{ whatIsLeft }}</span>
    </p>
    <div class="mt-2 flex items-center gap-2">
      <Button size="sm" variant="solid" tone="success" :disabled="conflicts.length > 0 || isMoving" @click="move('continue')"
        >Continue</Button
      >
      <Button
        v-if="status.operation.kind === 'rebase'"
        size="sm"
        title="Leave out the commit the rebase stopped at"
        :disabled="isMoving"
        @click="move('skip')"
        >Skip commit</Button
      >
      <Button size="sm" tone="danger" :disabled="isMoving" @click="abort(status.operation.kind)">Abort</Button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { OperationMove, RepositoryOperation } from '@apackdev/git';
import type { Read } from '@apackdev/state';
import Button from '@apackdev/ui/design/Button';
import Select from '@apackdev/ui/design/Select';
import { formatCount } from '@apackdev/ui/format';
import { useState } from '#generated/fe.ts';
import type { SlowStatus } from '#features/sourceControl/be/types.ts';
import { confirmWrite } from './confirmations.ts';
import NoticeLine from './NoticeLine.vue';
import SignInHelp from './SignInHelp.vue';
import { useCommit } from './useCommit.ts';

/** What there is to know of the checkout before its changes: what is not up to date, what can be undone, what git is in the middle of */
const { commit, status, conflicts, whenAnswered, send, part } = useCommit();
const { state: recovery, send: sendRecovery } = useState(() => part('recovery'));
const { state: remotes, send: sendRemotes } = useState(() => part('remotes'));

const WATCH_IS_SILENT =
  "Live updates aren't arriving for this repository: changes keep turning up that the watch never reported, as a network drive or the system's limit on watches can cause.";

/** What of git's own is off that would make it faster, as what turning it on does */
const speedUps = ({ fileMonitor, fileMonitorAvailable, untrackedCache }: SlowStatus) =>
  [
    ...(!fileMonitor && fileMonitorAvailable ? ['watching for changes itself'] : []),
    ...(untrackedCache ? [] : ['remembering untracked files']),
  ].join(' and ');

const repositories = computed(() =>
  (commit.value?.data.repositories ?? []).map(({ path, relative, kind }) => ({
    value: path,
    label: `${relative || 'This folder'}${kind === 'top' || kind === 'nested' ? '' : ` (${kind})`}`,
  })),
);

function discarded({ paths, notKept }: { readonly paths: readonly string[]; readonly notKept: readonly string[] }): string {
  const what = `Discarded ${paths.length === 1 ? paths[0] : `${paths.length} changes`}. What was removed is kept for 14 days.`;
  if (notKept.length === 0) return what;
  return `${what} ${notKept.length === 1 ? 'One file was' : `${notKept.length} files were`} too large to keep.`;
}

const leftAlone = (paths: readonly string[]) =>
  paths.length === 1
    ? `Restored, except ${paths[0]}, which has changed since and was left as it is.`
    : `Restored, except ${paths.length} files, which have changed since and were left as they are.`;

function underWay({ kind, subject, branch, step, steps }: Read<RepositoryOperation>): string {
  switch (kind) {
    case 'merge': {
      const into = status.value?.branch;
      return `Merging ${subject}${into && into !== 'HEAD' ? ` into ${into}` : ''}`;
    }
    case 'rebase':
      return `Rebasing ${branch ?? 'commits'} onto ${subject}${step ? ` (commit ${step} of ${steps})` : ''}`;
    case 'cherry-pick':
      return `Cherry-picking ${subject}`;
    case 'revert':
      return `Reverting ${subject}`;
  }
}

const whatIsLeft = computed(() => {
  const count = conflicts.value.length;
  if (count === 0) return 'Nothing is in conflict. Continue to finish it.';
  return `${count} ${count === 1 ? 'file is' : 'files are'} in conflict. Settle ${count === 1 ? 'it' : 'them'}, then continue.`;
});

const isMoving = computed(() => remotes.value?.pending.moveOperation === true);
const move = (how: OperationMove) => sendRemotes({ type: 'MOVE_OPERATION', move: how });

const abort = (kind: RepositoryOperation['kind']) =>
  whenAnswered(
    confirmWrite(
      `Abort the ${kind}`,
      `Give up the ${kind} in progress? The repository goes back to where it was before it began, and what was settled in it so far is lost.`,
      `Abort the ${kind}`,
    ),
    () => move('abort'),
  );
</script>
