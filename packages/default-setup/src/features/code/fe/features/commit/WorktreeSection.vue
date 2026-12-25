<template>
  <FoldedSection v-model:open="isOpen" :shown="list.length > 0" label="Worktrees" :count="list.length" :busy="isBusy">
    <template #beside>
      <IconButton :icon="Plus" label="Add worktree…" size="sm" :disabled="isBusy" @click="startAdding" />
    </template>
    <div :inert="isBusy" :class="isBusy && 'opacity-50'">
      <Tree
        label="Worktrees"
        :nodes="nodes"
        :row-height="SECTION_ROW"
        :menu="(node) => (node ? actionsOf(node.data) : [])"
        @open="!$event.isCurrent && switchTo($event.data.path)"
      >
        <template #icon="{ node: { data } }">
          <Tooltip v-if="data.isLocked" :text="data.lockedReason ? `Locked: ${data.lockedReason}` : 'Locked'" repeats>
            <span role="img" aria-label="Locked" class="shrink-0 text-warning"><Lock :size="12" /></span>
          </Tooltip>
          <GitFork v-else :size="12" class="shrink-0" :class="data.isCurrent ? 'text-accent' : 'text-fg-subtle'" aria-hidden="true" />
        </template>
        <template #name="{ node: { name, data } }">
          <SectionRow :title="name" :about="pathFrom(parentOf(parentOf(data.path)), data.path)" :hint="data.path">
            <Badge v-if="data.isCurrent" tone="accent">current</Badge>
          </SectionRow>
        </template>
        <template #after="{ node: { data } }"><RowActions :actions="actionsOf(data)" /></template>
      </Tree>
    </div>
  </FoldedSection>

  <Dialog
    v-model:open="isAdding"
    title="Add worktree"
    action="Add worktree"
    :action-disabled="!branch.trim() || !path.trim()"
    @submit="add"
  >
    <div class="space-y-3">
      <TextField v-model="branch" label="Branch" />
      <TextField v-model="path" label="Folder" />
      <Checkbox v-model="isNewBranch" label="New branch" />
    </div>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { FolderSync, GitFork, Lock, Plus, Trash2 } from 'lucide-vue-next';
import type { WorktreeEntry } from '@apackdev/git';
import type { Read } from '@apackdev/state';
import Badge from '@apackdev/ui/design/Badge';
import Checkbox from '@apackdev/ui/design/Checkbox';
import Dialog from '@apackdev/ui/design/Dialog';
import IconButton from '@apackdev/ui/design/IconButton';
import TextField from '@apackdev/ui/design/TextField';
import Tooltip from '@apackdev/ui/design/Tooltip';
import Tree, { type TreeNode } from '@apackdev/ui/design/Tree';
import { useState } from '#generated/fe.ts';
import { parentOf, pathFrom, pathIn } from '../../utils/file-paths.ts';
import { confirmWrite } from './confirmations.ts';
import FoldedSection from './FoldedSection.vue';
import RowActions, { type RowAction } from './RowActions.vue';
import SectionRow, { SECTION_ROW } from './SectionRow.vue';
import { DETACHED, useCommit } from './useCommit.ts';
import { isWorking } from './worktrees.ts';

/** The worktrees of the repository, one of which the panel is over */
const { code, whenAnswered, part } = useCommit();
const { state: worktrees, send } = useState(() => part('worktrees'));
send({ type: 'READ' });

type Worktree = Read<WorktreeEntry>;

const list = computed(() => worktrees.value?.data.list ?? []);
const isBusy = computed(() => worktrees.value !== undefined && isWorking(worktrees.value));
const isOpen = ref(false);

const nodes = computed(() =>
  list.value.map((worktree): TreeNode<Worktree> => ({
    id: worktree.path,
    name: worktree.branch || (worktree.isBare ? 'Bare repository' : DETACHED),
    isCurrent: worktree.isCurrent,
    data: worktree,
  })),
);

const switchTo = (to: string) => send({ type: 'SWITCH_TO', path: to });

const remove = (removed: string) =>
  whenAnswered(
    confirmWrite(
      'Remove this worktree?',
      "Its folder will be deleted and its branch kept. Git doesn't remove a worktree that has uncommitted changes.",
      'Remove worktree',
    ),
    () => send({ type: 'REMOVE', path: removed }),
  );

function actionsOf({ path: at, isCurrent, isBare, isMain, isLocked }: Worktree): RowAction[] {
  if (isCurrent) return [];
  return [
    { label: 'Switch to this worktree', icon: FolderSync, run: () => switchTo(at) },
    ...(isBare || isMain || isLocked ? [] : [{ label: 'Remove worktree…', icon: Trash2, danger: true, run: () => void remove(at) }]),
  ];
}

const isAdding = ref(false);
const branch = ref('');
const path = ref('');
const isNewBranch = ref(true);

function startAdding() {
  isOpen.value = true;
  branch.value = path.value = '';
  isNewBranch.value = true;
  isAdding.value = true;
}

// Beside the folder that is open, under the branch's name, until another path is typed
watch(branch, (name) => {
  const base = code.value.data.baseDirectory;
  const folder = name.trim().replace(/[/\\]/g, '-');
  path.value = folder && base ? pathIn(parentOf(base), folder) : folder;
});

function add() {
  isAdding.value = false;
  send({ type: 'ADD', path: path.value.trim(), branch: branch.value.trim(), createBranch: isNewBranch.value });
}
</script>
