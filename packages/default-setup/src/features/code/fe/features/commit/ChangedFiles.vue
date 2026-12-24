<template>
  <section class="px-1.5 py-2" :aria-label="title">
    <div class="mb-0.5 flex h-6 items-center gap-1 pl-1.5 pr-1">
      <h3
        class="min-w-0 flex-1 truncate text-2xs font-semibold uppercase tracking-wide"
        :class="isInConflict ? 'text-warning' : 'text-fg-subtle'"
        >{{ title }}</h3
      >
      <slot />
    </div>
    <Tree
      :label="title"
      :nodes="nodes"
      :expanded="expanded"
      :selection="[code.data.tabs.active ?? '']"
      :menu="(node) => (node ? actionsOf(node.data).menu : [])"
      file-names
      @open="!$event.data.isDirectory && emit('show', $event.data)"
      @update:expanded="toggleFolder"
    >
      <template #icon="{ node }">
        <GitMerge v-if="isInConflict" :size="12" class="shrink-0 text-warning" aria-hidden="true" />
        <Folder v-else-if="node.data.isDirectory" :size="12" class="shrink-0 text-fg-subtle" aria-hidden="true" />
      </template>
      <template #name="{ node }">
        <Tooltip :text="wholeName(node.data)" side="right" repeats>
          <span class="flex min-w-0 flex-1 items-baseline gap-1.5">
            <span class="truncate text-fg">{{ node.name }}</span>
            <!-- Cut at its start, its last names being what tells it from another -->
            <span v-if="directoryOf(node.data.path)" dir="rtl" class="min-w-0 shrink-[9999] truncate text-xs text-fg-subtle"
              ><span dir="ltr">{{ directoryOf(node.data.path) }}</span></span
            >
          </span>
        </Tooltip>
      </template>
      <template #after="{ node }">
        <Tooltip v-if="node.data.nameNotText" :text="NAME_NOT_TEXT">
          <span class="shrink-0 text-2xs text-warning" data-testid="name-not-text">name not text</span>
        </Tooltip>
        <LineCount :count="counts.get(`${node.data.staged} ${node.data.path}`)" />
        <Tooltip :text="changeOf(node.data).words" repeats>
          <span
            role="img"
            class="w-3 shrink-0 text-center text-xs font-medium"
            :class="changeOf(node.data).tone"
            :aria-label="changeOf(node.data).words"
            >{{ changeOf(node.data).letter }}</span
          >
        </Tooltip>
        <RowActions :actions="actionsOf(node.data).buttons" always />
      </template>
    </Tree>
    <p v-for="folder in cutShort" :key="folder" class="break-words px-1.5 py-1 text-xs text-fg-subtle">
      {{ folder }} holds more files than are listed here. Staging or discarding its row covers all of them.
    </p>
  </section>
</template>

<script lang="ts">
/** What can be done with a file: the buttons on its row, and its menu */
export interface FileActions {
  buttons: RowAction[];
  menu: MenuItem[];
}
</script>

<script setup lang="ts">
import { computed } from 'vue';
import { Folder, GitMerge } from 'lucide-vue-next';
import type { ConflictKind, GitStatusFile } from '@apackdev/git';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import Tooltip from '@apackdev/ui/design/Tooltip';
import Tree, { type TreeNode } from '@apackdev/ui/design/Tree';
import { diffTab } from '../../tabs/tabs.ts';
import LineCount from './LineCount.vue';
import RowActions, { type RowAction } from './RowActions.vue';
import { useCommit } from './useCommit.ts';

/** Changed files that stand alike: staged, in conflict, or neither. The one whose change is in the tab in front is selected */
const { files } = defineProps<{
  title: string;
  files: readonly GitStatusFile[];
  actionsOf: (file: GitStatusFile) => FileActions;
  isInConflict?: boolean;
}>();
const emit = defineEmits<{ show: [file: GitStatusFile] }>();
defineSlots<{ /** Buttons for all of them */ default?(): unknown }>();

const { code, commit, status, send } = useCommit();

const NAME_NOT_TEXT = "Its name isn't valid text, so git can't be asked about it by name. What is done to all files leaves it out.";

const lastSlash = (path: string) => path.replace(/\/$/, '').lastIndexOf('/');
/** A folder's name keeps the slash git ends it with */
const nameOf = (path: string) => path.slice(lastSlash(path) + 1);
const directoryOf = (path: string) => path.slice(0, Math.max(lastSlash(path), 0));
const wholeName = ({ path, originalPath }: GitStatusFile) => (originalPath ? `${originalPath} → ${path}` : path);

const openFolders = computed(() => commit.value?.data.openFolders ?? {});
const cutShort = computed(() => files.map(({ path }) => path).filter((path) => openFolders.value[path]?.truncated));

/** What is in a folder git tracks nothing of, which is one row for all of it. It is unknown until it was read */
function filesIn(folder: string) {
  const open = openFolders.value[folder];
  if (!open || (open.files.length === 0 && commit.value?.pending.readFolder[folder])) return undefined;
  return open.files.map((path) => nodeOf({ path, status: 'untracked', staged: false }));
}

function nodeOf(file: GitStatusFile): TreeNode<GitStatusFile> {
  const { path, originalPath, staged, isDirectory } = file;
  return {
    id: diffTab(commit.value?.data.directory ?? '', path, staged).id,
    name: originalPath ? `${nameOf(originalPath)} → ${nameOf(path)}` : nameOf(path),
    data: file,
    ...(isDirectory && { isBranch: true, children: filesIn(path) }),
  };
}

const nodes = computed(() => files.map(nodeOf));
const expanded = computed(() => nodes.value.filter(({ data }) => data.path in openFolders.value).map(({ id }) => id));

function toggleFolder(ids: readonly string[]) {
  const toggled = nodes.value.find(({ id }) => ids.includes(id) !== expanded.value.includes(id));
  if (toggled) send({ type: 'commit.TOGGLE_FOLDER', path: toggled.data.path });
}

const counts = computed(() => new Map(status.value?.counts?.map((count) => [`${count.staged} ${count.path}`, count])));

const CHANGES = {
  modified: { letter: 'M', words: 'Modified', tone: 'text-warning' },
  added: { letter: 'A', words: 'Added', tone: 'text-success' },
  deleted: { letter: 'D', words: 'Deleted', tone: 'text-danger' },
  renamed: { letter: 'R', words: 'Renamed', tone: 'text-info' },
  copied: { letter: 'C', words: 'Copied', tone: 'text-info' },
  untracked: { letter: 'U', words: 'Untracked', tone: 'text-fg-subtle' },
  typechange: { letter: 'T', words: 'Changed to another kind of file', tone: 'text-warning' },
  unmerged: { letter: 'C', words: 'In conflict', tone: 'text-danger' },
} satisfies Record<GitStatusFile['status'], { letter: string; words: string; tone: string }>;

/** How a file is in conflict: "here" is the side the checkout was on, as git's "ours" is */
const CONFLICTS: Record<ConflictKind, string> = {
  'both-modified': 'Modified on both sides',
  'both-added': 'Added on both sides',
  'both-deleted': 'Deleted on both sides',
  'added-by-us': 'Added here',
  'added-by-them': 'Added by the incoming side',
  'deleted-by-us': 'Deleted here, modified by the incoming side',
  'deleted-by-them': 'Modified here, deleted by the incoming side',
};

function changeOf(file: GitStatusFile) {
  const { letter, words, tone } = CHANGES[file.status];
  return { letter, words: file.conflict ? `${words}: ${CONFLICTS[file.conflict]}` : words, tone };
}
</script>
