<template>
  <div class="flex h-full min-w-0 flex-col overflow-hidden">
    <CodePanelHeader :icon="FolderOpen" title="Explorer">
      <template v-if="folder" #actions>
        <IconButton :icon="FolderPlus" label="New folder" @click="send({ type: 'explorer.CREATE_FOLDER', folder: chosenFolder() })" />
        <IconButton :icon="RefreshCw" label="Refresh" @click="refresh" />
      </template>
    </CodePanelHeader>

    <NoDirectoryState v-if="!folder" />
    <div v-else class="min-h-0 flex-1 overflow-y-auto p-1">
      <LoadState :of="read" what="the folder" />
      <Tree
        v-if="nodes"
        ref="tree"
        label="Files"
        :nodes="nodes"
        :expanded="explorer?.data.openFolders"
        :selection="explorer?.data.selectedPaths"
        :renaming="explorer?.data.renamingPath"
        multiple
        renamable
        enter-renames
        :file-names="isFile"
        movable
        takes-files
        :menu="menuOf"
        :validate-name="problemWith"
        empty-text="This folder is empty"
        @update:expanded="send({ type: 'explorer.SET_OPEN_FOLDERS', folders: $event })"
        @update:selection="send({ type: 'explorer.SELECT_ITEMS', paths: $event })"
        @update:renaming="send({ type: 'explorer.EDIT_NAME', path: $event })"
        @open="open"
        @keep="keep"
        @rename="rename"
        @remove="remove"
        @move="move"
        @drag="addPaths"
        @drop-files="addFiles"
      >
        <template #icon="{ node, isOpen }">
          <component :is="node.icon ?? (isOpen ? FolderOpen : Folder)" :size="14" class="shrink-0 text-fg-subtle" aria-hidden="true" />
        </template>
        <template #empty><EmptyState :icon="FolderOpen" title="This folder is empty" /></template>
      </Tree>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue';
import { Folder, FolderOpen, FolderPlus, RefreshCw } from 'lucide-vue-next';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import LoadState from '@apackdev/ui/design/LoadState';
import Tree, { type TreeMove, type TreePlace } from '@apackdev/ui/design/Tree';
import { useState } from '#generated/fe.ts';
import { useOpenFile } from '../../composables/useOpenFile.ts';
import { isAtOrUnder, parentOf, pathFrom, pathIn } from '../../utils/file-paths.ts';
import CodePanelHeader from '../CodePanelHeader.vue';
import NoDirectoryState from '../NoDirectoryState.vue';
import { confirmDelete } from './deleting.ts';
import { createNodes, type FileNode } from './nodes.ts';
import { useFileMenu } from './useFileMenu.ts';

/** The files of the folder that is open, as a tree */
const { state: code, send: sendCode, child } = useState('code');
const { state: explorer, send } = useState(() => child('explorer'));
const openFile = useOpenFile();

const folder = computed(() => code.value.data.baseDirectory);
const listings = computed(() => explorer.value?.data.listings ?? {});
const filesIn = (path: string) => listings.value[path]?.files ?? [];

const refresh = () => send({ type: 'explorer.REFRESH_TREE' });
send({ type: 'explorer.SHOWN' });
// What git leaves out of a repository, and what is in none, is read again as somebody comes back to the window
window.addEventListener('focus', refresh);
onBeforeUnmount(() => {
  window.removeEventListener('focus', refresh);
  send({ type: 'explorer.HIDDEN' });
});

const read = computed(() => {
  const { files, problem } = listings.value[folder.value] ?? {};
  return { data: files, error: problem, refresh };
});

const openFiles = computed(() => code.value.data.tabs.tabs.filter((tab) => tab.kind === 'file'));
const nodesIn = createNodes();
const nodes = computed(() => {
  const inFront = openFiles.value.find(({ id }) => id === code.value.data.tabs.active)?.path;
  return nodesIn(folder.value, { listings: listings.value, inFront });
});

const isFile = ({ data }: FileNode) => data.type === 'file';

function problemWith({ id, name: before }: FileNode, name: string) {
  if (/[/\\]/.test(name)) return "A name can't contain / or \\";
  return name !== before && filesIn(parentOf(id)).some((file) => file.name === name) ? `“${name}” already exists here` : undefined;
}

/** Where a folder is made: in the one that is selected, or beside a file that is */
function chosenFolder(): string {
  const [path] = explorer.value?.data.selectedPaths ?? [];
  if (path === undefined) return folder.value;
  const parent = parentOf(path);
  return filesIn(parent).some((file) => file.path === path && file.type === 'directory') ? path : parent;
}

function open({ id, data }: FileNode) {
  if (data.type === 'file') openFile(id);
}
/** Keeps the tab of a file that was opened as a preview */
function keep({ id: path }: FileNode) {
  const tab = openFiles.value.find((file) => file.path === path);
  if (tab) sendCode({ type: 'KEEP_TAB', id: tab.id });
}

const rename = ({ id }: FileNode, name: string) => send({ type: 'explorer.RENAME_FILE', oldPath: id, newPath: pathIn(parentOf(id), name) });

async function remove(chosen: readonly FileNode[]) {
  const files = chosen.map(({ data }) => data);
  const unsaved = openFiles.value
    .filter((tab) => tab.isUnsaved && files.some(({ path }) => isAtOrUnder(tab.path, path)))
    .map((tab) => pathFrom(folder.value, tab.path));
  if (!(await confirmDelete(files, unsaved))) return;
  for (const { path } of files) send({ type: 'explorer.DELETE_FILE', path });
}

const pathOf = ({ target }: TreePlace<FileNode['data']>) => target?.id ?? folder.value;
const move = ({ nodes: moved, ...place }: TreeMove<FileNode['data']>) =>
  send({ type: 'explorer.MOVE_ITEMS', sourcePaths: moved.map(({ id }) => id), targetDir: pathOf(place) });

/** Dropped where text is written, the files are their paths */
const addPaths = ({ dataTransfer }: DragEvent, dragged: FileNode[]) =>
  dataTransfer?.setData('text/plain', dragged.map(({ id }) => id).join('\n'));

function addFiles(files: File[], place: TreePlace<FileNode['data']>) {
  const paths = files.flatMap((file) => window.electronAPI?.fileUtils.getPathForFile(file) || []);
  if (paths.length > 0) send({ type: 'explorer.COPY_FILES', sourcePaths: paths, targetDir: pathOf(place) });
}

const menuOf = useFileMenu({ nodes: () => nodes.value ?? [], remove });

const tree = useTemplateRef<{ reveal(path: string): void }>('tree');
/** Whether a row can be drawn for it: its folder was read, and each above that, which come in any order */
const isRead = (path: string): boolean =>
  path === folder.value || (filesIn(parentOf(path)).some((file) => file.path === path) && isRead(parentOf(path)));
/** What is to be brought into view, once its row is there */
const toReveal = computed(() => {
  const path = explorer.value?.data.revealPath;
  return path && isRead(path) ? path : undefined;
});
watch(
  toReveal,
  async (path) => {
    if (!path) return;
    await nextTick();
    tree.value?.reveal(path);
    send({ type: 'explorer.CLEAR_REVEAL' });
  },
  { immediate: true },
);
// Shown again, it is where it was left: at what is selected
onMounted(() => {
  const path = explorer.value?.data.selectedPaths.at(-1);
  if (path !== undefined) tree.value?.reveal(path);
});
</script>
