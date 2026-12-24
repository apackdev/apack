<template>
  <EmptyState v-if="files.length === 0" :icon="GitBranch" title="No changes" :text="`Compared with ${comparison.input.baseBranch}`" />
  <template v-else>
    <div class="flex h-9 shrink-0 items-center gap-2 border-b border-line pl-3 pr-2">
      <div class="min-w-0 flex-1"><PRBranches :head="pr?.headRefName ?? (branch || 'HEAD')" :base="comparison.input.baseBranch" /></div>
      <IconButton
        v-if="folders.length > 0"
        :icon="expanded.length > 0 ? ChevronsDownUp : ChevronsUpDown"
        :label="expanded.length > 0 ? COLLAPSE : EXPAND"
        size="sm"
        @click="folded = expanded.length > 0 ? folders : []"
      />
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto px-1.5 py-1">
      <Tree
        label="Changed files"
        :nodes="nodes"
        :expanded="expanded"
        :selection="[code.data.tabs.active ?? '']"
        :menu="menuOf"
        file-names
        @open="view($event.data)"
        @update:expanded="folded = folders.filter((id) => !$event.includes(id))"
      >
        <template #icon="{ node }">
          <component :is="isFile(node.data) ? FileCode : Folder" :size="14" class="shrink-0 text-fg-subtle" aria-hidden="true" />
        </template>
        <template #name="{ node }">
          <Tooltip :text="isFile(node.data) ? wholeName(node.data.file) : node.data.path" side="right" repeats>
            <span class="min-w-0 flex-1 truncate text-fg">{{ node.name }}</span>
          </Tooltip>
        </template>
        <template #after="{ node }">
          <template v-if="isFile(node.data)">
            <ChangeLetter :status="node.data.file.status" />
            <RowActions :actions="opening(node.data)" always />
          </template>
          <span v-else class="shrink-0 text-xs text-fg-subtle">{{ formatCount(node.data.count) }}</span>
        </template>
      </Tree>
    </div>
  </template>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronsDownUp, ChevronsUpDown, Copy, File, FileCode, Folder, GitBranch } from 'lucide-vue-next';
import type { GitStatusFile } from '@apackdev/git';
import { useShell } from '@apackdev/sdk/fe';
import type { Read } from '@apackdev/state';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import Tooltip from '@apackdev/ui/design/Tooltip';
import Tree, { type TreeNode } from '@apackdev/ui/design/Tree';
import { formatCount } from '@apackdev/ui/format';
import { useCopyGitPath } from '../../composables/useCopyGitPath.ts';
import { pullRequestTab } from '../../tabs/tabs.ts';
import { wholeName } from '../../utils/file-paths.ts';
import ChangeLetter from '../ChangeLetter.vue';
import RowActions, { type RowAction } from '../commit/RowActions.vue';
import type { Comparison } from './comparison.ts';
import { fileNodes, foldersOf, isFile, type Changed } from './file-nodes.ts';
import PRBranches from './PRBranches.vue';
import { usePullRequest } from './usePullRequest.ts';

/** The files the pull request changes, or the branch would with one. The one whose change is in the tab in front is selected */
const { comparison, files } = defineProps<{ comparison: Comparison; files: readonly Read<GitStatusFile>[] }>();

const { code, open, pr, branch, isCheckedOut, send } = usePullRequest();
const { copyPath, copyRelativePath } = useCopyGitPath();
const shell = useShell();

const nodes = computed(() => {
  const folder = open.value?.data.directory ?? '';
  return fileNodes(files, (path) => pullRequestTab({ folder, path, ...comparison.input }).id);
});

const folders = computed(() => foldersOf(nodes.value));
/** Those that were closed: one that comes to be is open, as all of them are at first */
const folded = ref<string[]>([]);
const expanded = computed(() => folders.value.filter((id) => !folded.value.includes(id)));

const COLLAPSE = 'Collapse all folders';
const EXPAND = 'Expand all folders';

// The canvas may be put away for the chat, and what is opened there is to be seen
function view(changed: Changed) {
  if (!isFile(changed)) return;
  shell.restoreChat();
  send({ type: 'pr.VIEW_DIFF', path: changed.path, originalPath: changed.file.originalPath });
}

/** The way to the file itself, which is not there where what is checked out has it deleted */
function opening({ path, file }: Extract<Changed, { file: unknown }>): RowAction[] {
  if (file.status === 'deleted' && (!pr.value || isCheckedOut.value)) return [];
  const run = () => {
    shell.restoreChat();
    send({ type: 'pr.OPEN_FILE', path });
  };
  return [{ label: 'Open file', icon: File, run }];
}

function menuOf(node: TreeNode<Changed> | undefined): MenuItem[] {
  if (node && isFile(node.data)) {
    const { path } = node.data;
    return [
      ...opening(node.data),
      { label: 'Copy path', icon: Copy, run: () => copyPath(path) },
      { label: 'Copy relative path', icon: Copy, run: () => void copyRelativePath(path) },
    ];
  }
  if (folders.value.length === 0) return [];
  return [
    { label: EXPAND, icon: ChevronsUpDown, run: () => (folded.value = []) },
    { label: COLLAPSE, icon: ChevronsDownUp, run: () => (folded.value = folders.value) },
  ];
}
</script>
