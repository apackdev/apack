<template>
  <template v-if="files.length > 0">
    <ChangedFiles v-if="staged.length > 0" title="Staged changes" :files="staged" :actions-of="stagedActions" @show="show">
      <IconButton :icon="Minus" label="Unstage all" size="sm" :disabled="byName(staged).length === 0" @click="unstage(byName(staged))" />
    </ChangedFiles>
    <ChangedFiles
      v-if="conflicts.length > 0"
      title="Merge changes"
      :files="conflicts"
      :actions-of="conflictActions"
      is-in-conflict
      @show="show"
    >
      <IconButton :icon="RotateCcw" label="Accept all ours (HEAD)" tone="danger" size="sm" @click="acceptAllOurs" />
      <IconButton :icon="Plus" label="Stage all merge files" size="sm" @click="stage(conflicts.map(({ path }) => path))" />
    </ChangedFiles>
    <ChangedFiles v-if="unstaged.length > 0" title="Changes" :files="unstaged" :actions-of="unstagedActions" @show="show">
      <IconButton
        :icon="RotateCcw"
        label="Discard all changes"
        tone="danger"
        size="sm"
        :disabled="byName(unstaged).length === 0"
        @click="discard(byName(unstaged))"
      />
      <IconButton
        :icon="Plus"
        label="Stage all changes"
        size="sm"
        :disabled="byName(unstaged).length === 0"
        @click="stage(byName(unstaged))"
      />
    </ChangedFiles>
  </template>
  <EmptyState v-else-if="isClean" :icon="GitCommit" title="No changes to commit" text="Working tree is clean" />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Archive, Check, Copy, File, FolderSync, GitCommit, Minus, Plus, RotateCcw } from 'lucide-vue-next';
import type { GitStatusFile } from '@apackdev/git';
import { useShell } from '@apackdev/sdk/fe';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import { useState } from '#generated/fe.ts';
import { useCopyGitPath } from '../../composables/useCopyGitPath.ts';
import ChangedFiles, { type FileActions } from './ChangedFiles.vue';
import { confirmWrite } from './confirmations.ts';
import { isNothingRead } from './reports.ts';
import type { RowAction } from './RowActions.vue';
import { useCommit } from './useCommit.ts';

/** The files git says are changed, by where their changes are, and what can be done with one or with all of them */
const { commit, status, files, staged, conflicts, unstaged, progressOf, whenAnswered, send, part } = useCommit();
const { state: composer } = useState(() => part('composer'));
const { send: sendRecovery } = useState(() => part('recovery'));
const { send: sendStashes } = useState(() => part('stashes'));
const { copyPath, copyRelativePath } = useCopyGitPath();
const shell = useShell();

/** Nothing is said of a checkout git could not read, or has not read yet */
const isClean = computed(() => status.value !== undefined && !isNothingRead(commit.value?.data.failure ?? null));

/** The paths of those git can be asked about by name: it refuses all that is asked of it with one that it can't */
const byName = (among: readonly GitStatusFile[]) => among.filter((file) => !file.nameNotText).map((file) => file.path);

const stage = (paths: string[]) => send({ type: 'commit.STAGE_FILES', paths });
const unstage = (paths: string[]) => send({ type: 'commit.UNSTAGE_FILES', paths });
const discard = (paths: string[]) => sendRecovery({ type: 'DISCARD', paths });
const resolve = (path: string, strategy: 'ours' | 'theirs') => send({ type: 'commit.RESOLVE_CONFLICT', path, strategy });

const acceptAllOurs = () =>
  whenAnswered(
    confirmWrite(
      'Accept all ours (HEAD)',
      'Accept HEAD version for all conflicted files? This discards all incoming changes from the merge/stash.',
      'Accept all ours',
    ),
    () => send({ type: 'commit.RESOLVE_ALL_CONFLICTS', strategy: 'ours' }),
  );

/** Stashes the changes of one file under its name, and leaves the rest as they are */
const stash = (path: string) =>
  sendStashes({ type: 'STASH', message: path, paths: [path], takesMessage: path === composer.value?.data.message });

// The canvas may be put away for the chat, and what is opened there is to be seen
function show({ path, staged: isStaged }: GitStatusFile) {
  shell.restoreChat();
  send({ type: 'commit.VIEW_DIFF', path, staged: isStaged });
}
function openFile(file: GitStatusFile) {
  shell.restoreChat();
  send({ type: 'commit.OPEN_FILE', file });
}

/** A file's own buttons and rows, after those every file has */
function withCommon(file: GitStatusFile, buttons: RowAction[], rows: RowAction[]): FileActions {
  const opening: RowAction[] =
    file.status === 'deleted' || file.isDirectory ? [] : [{ label: 'Open file', icon: File, run: () => openFile(file) }];
  return {
    buttons: [...opening, ...buttons],
    menu: [
      ...opening,
      { label: 'Copy path', icon: Copy, run: () => copyPath(file.path) },
      { label: 'Copy relative path', icon: Copy, run: () => void copyRelativePath(file.path) },
      { separator: true },
      ...rows,
    ],
  };
}

const stashing = (path: string): RowAction => ({ label: 'Stash this file', icon: Archive, run: () => stash(path) });

function stagedActions(file: GitStatusFile): FileActions {
  const unstaging: RowAction = { label: 'Unstage', icon: Minus, run: () => unstage([file.path]) };
  return withCommon(file, [unstaging], [unstaging, stashing(file.path)]);
}

function conflictActions(file: GitStatusFile): FileActions {
  const settling: RowAction[] = [
    { label: 'Accept ours', icon: RotateCcw, run: () => resolve(file.path, 'ours') },
    { label: 'Accept theirs', icon: Check, run: () => resolve(file.path, 'theirs') },
    { label: 'Mark as resolved (stage as is)', icon: Plus, run: () => stage([file.path]) },
  ];
  return withCommon(file, settling, settling);
}

function unstagedActions(file: GitStatusFile): FileActions {
  const { path } = file;
  const updating = commit.value?.data.updatingSubmodule;
  const isUpdating = updating === path;
  const submodule: RowAction[] = file.submodule?.commit
    ? [
        {
          label: isUpdating ? `Updating submodule${progressOf('submodule')}` : 'Update submodule to the commit this repository records',
          icon: FolderSync,
          isBusy: isUpdating,
          disabled: Boolean(updating) && !isUpdating,
          run: () => send({ type: 'commit.UPDATE_SUBMODULE', path }),
        },
      ]
    : [];
  const staging: RowAction = { label: 'Stage', icon: Plus, run: () => stage([path]) };
  const discarding: RowAction = { label: 'Discard changes', icon: RotateCcw, danger: true, run: () => discard([path]) };
  return withCommon(
    file,
    [...submodule, discarding, staging],
    [staging, ...submodule, ...(file.isDirectory ? [] : [stashing(path)]), discarding],
  );
}
</script>
