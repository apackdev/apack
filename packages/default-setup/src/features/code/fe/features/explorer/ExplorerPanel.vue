<template>
  <div class="@container flex flex-col h-full">
    <!-- Header -->
    <CodePanelHeader :icon="FolderOpen" title="Explorer">
      <template #actions>
        <button
          v-if="baseDirectory"
          type="button"
          @click="handleCreateNewFolder()"
          class="p-1.5 text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800 rounded transition-colors"
          title="Create new folder"
        >
          <FolderPlus :size="16" />
        </button>
        <button
          v-if="baseDirectory"
          type="button"
          @click="send({ type: 'explorer.REFRESH_TREE' })"
          class="p-1.5 text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800 rounded transition-colors"
          title="Refresh"
        >
          <RefreshCw :size="16" />
        </button>
      </template>
    </CodePanelHeader>

    <!-- Delete Confirmation Dialog -->
    <Dialog
      role="alertdialog"
      size="sm"
      :open="showDeleteDialog"
      :title="`Delete ${fileToDelete?.type === 'directory' ? 'Directory' : 'File'}`"
      :description="deleteDescription"
      action="Delete"
      danger
      @update:open="cancelDelete"
      @submit="handleDelete"
    />

    <!-- Files view -->
    <template v-if="baseDirectory">
      <!-- Error alert banner -->
      <div v-if="showError" class="flex items-center gap-2 px-3 py-1.5 bg-red-950/60 border-b border-red-900/50 text-red-300 text-xs">
        <AlertCircle :size="14" class="shrink-0" />
        <span class="flex-1 truncate">{{ explorer?.data.error }}</span>
        <button
          type="button"
          aria-label="Dismiss"
          @click="dismissedError = explorer?.data.error"
          class="shrink-0 p-0.5 rounded hover:bg-red-900/50 text-red-400 hover:text-red-200 transition-colors"
        >
          <X :size="14" />
        </button>
      </div>

      <div v-if="explorer?.data.loadingDirs[baseDirectory] && rootFiles.length === 0" class="flex items-center justify-center flex-1">
        <div class="text-sm text-neutral-400">Loading...</div>
      </div>

      <EmptyState
        v-else-if="rootFiles.length === 0"
        :icon="FolderOpen"
        title="Directory is empty"
        subtitle="This folder contains no files"
      />

      <div
        v-else-if="rootFiles.length > 0"
        ref="treeContainerRef"
        role="tree"
        aria-label="Files"
        aria-multiselectable="true"
        :aria-activedescendant="currentPath && treeItemId(currentPath)"
        class="flex-1 overflow-auto focus:outline-none"
        @click="handleEmptySpaceClick"
        @dragover.prevent="onEmptySpaceDragOver"
        @drop="onEmptySpaceDrop"
        @keydown="handleKeydown"
        tabindex="0"
      >
        <ExplorerTreeItem v-for="file in rootFiles" :key="file.path" :file="file" :depth="0" />
      </div>
    </template>

    <!-- Show empty state when no directory selected -->
    <NoDirectoryState v-else />
  </div>
</template>

<script setup lang="ts">
import { useSettings, useState } from '#generated/fe.ts';
import { ref, computed, provide, nextTick, watch } from 'vue';
import Dialog from '@apackdev/ui/design/Dialog';
import { announce } from '@apackdev/ui/composables/announce';
import ExplorerTreeItem from '#features/code/fe/features/explorer/ExplorerTreeItem.vue';
import CodePanelHeader from '#features/code/fe/features/CodePanelHeader.vue';
import NoDirectoryState from '#features/code/fe/features/NoDirectoryState.vue';
import EmptyState from '#features/code/fe/features/EmptyState.vue';
import { FolderOpen, FolderPlus, RefreshCw, AlertCircle, X } from 'lucide-vue-next';
import { useExplorerSelection } from './composables/useExplorerSelection.ts';
import { useExplorerDragDrop } from './composables/useExplorerDragDrop.ts';
import { treeItemId } from './tree-item-id.ts';
import { isAtOrUnder } from '../../utils/file-paths.ts';
import type { FileInfo } from '#features/code/be/types.ts';

// State selectors
const { state: code, send: sendCode, child } = useState('code');
const { state: explorer, send } = useState(() => child('explorer'));
const { send: sendTerminal } = useState(() => child('terminal'));
const baseDirectory = computed(() => code.value.data.baseDirectory);
const rootFiles = computed(() => explorer.value?.data.rootFiles ?? []);
const expandedDirs = computed(() => explorer.value?.data.expandedDirs ?? {});
const dirContents = computed(() => explorer.value?.data.dirContents ?? {});
const selectedPaths = computed(() => explorer.value?.data.selectedPaths ?? []);
/** An item the keys went to without selecting it, until the selection is another */
const besideSelection = ref<string | null>(null);
watch(
  selectedPaths,
  () => {
    besideSelection.value = null;
  },
  { flush: 'sync' },
);
/** The item the keys are on: the one selected last, or one they went to without selecting it */
const currentPath = computed(() => besideSelection.value ?? selectedPaths.value.at(-1));

/** A file or folder the tree has read, whether or not it is showing */
const findFile = (path: string): FileInfo | undefined =>
  [rootFiles.value, ...Object.values(dirContents.value)].flat().find((file) => file.path === path);

// Error dismissal
const dismissedError = ref<string | null>();
const showError = computed(() => Boolean(explorer.value?.data.error) && explorer.value?.data.error !== dismissedError.value);

/** The files that are open in tabs */
const openFiles = computed(() => code.value.data.tabs.tabs.filter((tab) => tab.kind === 'file'));

function openFile(path: string, editorMode?: 'richText' | 'plainText') {
  sendCode({ type: 'OPEN_FILE', path, editorMode });
}

/** Keeps the tab of a file that was opened as a preview */
function keepFile(path: string) {
  const tab = openFiles.value.find((file) => file.path === path);
  if (tab) sendCode({ type: 'KEEP_TAB', id: tab.id });
}

// Delete functionality
const showDeleteDialog = ref(false);
const fileToDelete = ref<FileInfo | null>(null);
/** Deleting closes the tabs of what is deleted, so the ones holding text nobody saved are named first */
const deleteDescription = computed(() => {
  const file = fileToDelete.value;
  if (!file) return '';
  const question = `Are you sure you want to delete '${file.name}'? This action cannot be undone.`;
  const unsaved = openFiles.value
    .filter((tab) => tab.isUnsaved && isAtOrUnder(tab.path, file.path))
    // From the folder, since files in two of its folders may have one name
    .map((tab) => tab.path.slice(file.path.length + 1) || file.name);
  if (unsaved.length === 0) return question;
  return unsaved.length === 1
    ? `${question} "${unsaved[0]}" is open with changes that are not saved, and they are lost with it.`
    : `${question} ${unsaved.length} files are open with changes that are not saved, and they are lost with them: ${unsaved.join(', ')}.`;
});
// Local ref for inline rename — set when creating a folder, consumed by the tree item on mount
const pendingRenamePath = ref<string | null>(null);

// Rename trigger — set by Enter key, consumed by the matching tree item
const renameTriggerPath = ref<string | null>(null);

// Container ref for restoring focus after rename
const treeContainerRef = ref<HTMLElement | null>(null);

// Build flattened visible paths for shift-range selection
function getFlattenedVisiblePaths(): string[] {
  const paths: string[] = [];
  function walk(files: readonly FileInfo[]) {
    for (const file of files) {
      paths.push(file.path);
      if (file.type === 'directory' && Boolean(expandedDirs.value[file.path])) {
        const children = dirContents.value[file.path] || [];
        walk(children);
      }
    }
  }
  walk(rootFiles.value);
  return paths;
}

// Selection composable
const { selectItem, selectOnly, selectTo, clearSelection, toggleSelectAll } = useExplorerSelection({
  selectedPaths,
  onSelect: (paths: string[]) => {
    send({ type: 'explorer.SELECT_ITEMS', paths });
    // One selected alone is said as the item the tree is on
    if (paths.length !== 1) announce(`${paths.length} selected`);
  },
});

function moveItems(sourcePaths: string[], targetDir: string) {
  send({ type: 'explorer.MOVE_ITEMS', sourcePaths, targetDir });
}

// Drag-drop composable
const {
  isDragging,
  isExternalFileDrag,
  handleDragStart,
  handleDragOver,
  handleDragLeave,
  handleDrop,
  handleDropOnEmptySpace,
  handleDragEnd,
  selectedFor,
  getItemDragClass,
  getDropIndicatorStyle,
} = useExplorerDragDrop({
  selectedPaths,
  onMove: moveItems,
  onCopyFiles: (sourcePaths, targetDir) => {
    send({ type: 'explorer.COPY_FILES', sourcePaths, targetDir });
  },
});

// Provide callbacks to tree items via inject
provide('explorer-select-item', (path: string, event: MouseEvent) => {
  const flatPaths = getFlattenedVisiblePaths();
  selectItem(path, flatPaths, event);
});
provide('explorer-expand-dir', (path: string) => {
  send({ type: 'explorer.EXPAND_DIRECTORY', path });
});
provide('explorer-collapse-dir', (path: string) => {
  send({ type: 'explorer.COLLAPSE_DIRECTORY', path });
});
provide('explorer-open-file', openFile);

const codeSettings = useSettings('code');
const storedCodeSettings = codeSettings.value;
const mdEditorDefault = computed(() => storedCodeSettings.value?.mdEditorDefault ?? false);
provide('explorer-md-editor-default', () => mdEditorDefault.value);

provide('explorer-rename', (oldPath: string, newName: string) => {
  const pathParts = oldPath.split('/');
  pathParts[pathParts.length - 1] = newName;
  const newPath = pathParts.join('/');
  send({ type: 'explorer.RENAME_FILE', oldPath, newPath });
});
provide('explorer-delete', (file: FileInfo) => {
  fileToDelete.value = file;
  showDeleteDialog.value = true;
});
provide('explorer-open-terminal', (path: string) => {
  sendTerminal({ type: 'terminal.CREATE', cwd: path, target: 'tab' });
});
provide('explorer-search-in-folder', (path: string) => {
  sendCode({ type: 'SEARCH_IN_FOLDER', folder: path });
});
provide('explorer-promote-preview', keepFile);
provide('explorer-selected-paths', () => selectedPaths.value);
provide('explorer-current-path', () => currentPath.value);
provide('explorer-selected-for', selectedFor);
provide('explorer-move-items', moveItems);
provide('explorer-expanded-dirs', () => expandedDirs.value);
provide('explorer-dir-contents', () => dirContents.value);
provide('explorer-loading-dirs', () => explorer.value?.data.loadingDirs ?? {});
provide('explorer-base-directory', () => baseDirectory.value || '');
provide('explorer-check-auto-rename', (itemPath: string): boolean => {
  if (pendingRenamePath.value === itemPath) {
    pendingRenamePath.value = null;
    return true;
  }
  return false;
});
provide('explorer-rename-trigger', {
  get: () => renameTriggerPath.value,
  clear: () => {
    renameTriggerPath.value = null;
  },
});
provide('explorer-reveal-path', () => explorer.value?.data.revealPath ?? null);
provide('explorer-clear-reveal', () => {
  send({ type: 'explorer.CLEAR_REVEAL' });
});

provide('explorer-restore-focus', () => {
  nextTick(() => treeContainerRef.value?.focus());
});

// Drag-drop provides
provide('explorer-drag-start', (e: DragEvent, path: string) => handleDragStart(e, path));
provide('explorer-drag-over', (e: DragEvent, path: string, isDirectory: boolean) => handleDragOver(e, path, isDirectory));
provide('explorer-drag-leave', (e: DragEvent) => handleDragLeave(e));
provide('explorer-drop', (e: DragEvent, path: string, isDirectory: boolean) => handleDrop(e, path, isDirectory));
provide('explorer-drag-end', () => handleDragEnd());
provide('explorer-get-drag-class', (path: string) => getItemDragClass(path));
provide('explorer-get-drop-indicator', (path: string) => getDropIndicatorStyle(path));

const createFolderIn = (targetDir: string) => {
  const existingFiles = targetDir === baseDirectory.value ? rootFiles.value : dirContents.value[targetDir] || [];
  const existingNames = new Set(existingFiles.map((f) => f.name));

  let folderName = 'New Folder';
  if (existingNames.has(folderName)) {
    let counter = 2;
    while (existingNames.has(`New Folder (${counter})`)) counter++;
    folderName = `New Folder (${counter})`;
  }

  const newPath = `${targetDir}/${folderName}`;
  pendingRenamePath.value = newPath;
  send({ type: 'explorer.EXPAND_DIRECTORY', path: targetDir });
  send({ type: 'explorer.CREATE_DIRECTORY', path: newPath });
};

provide('explorer-create-folder-in', createFolderIn);

// Event handlers
const confirmDelete = (file: FileInfo) => {
  fileToDelete.value = file;
  showDeleteDialog.value = true;
};

const handleDelete = () => {
  if (fileToDelete.value) {
    send({ type: 'explorer.DELETE_FILE', path: fileToDelete.value.path });
    showDeleteDialog.value = false;
    fileToDelete.value = null;
  }
};

const cancelDelete = () => {
  showDeleteDialog.value = false;
  fileToDelete.value = null;
};

const handleCreateNewFolder = () => {
  // Determine target directory: first selected directory, or baseDirectory
  let targetDir = baseDirectory.value;
  for (const path of selectedPaths.value) {
    if (findFile(path)?.type === 'directory') {
      targetDir = path;
      break;
    }
  }

  if (!targetDir) return;
  createFolderIn(targetDir);
};

const handleEmptySpaceClick = (e: MouseEvent) => {
  // Only clear if clicking on the empty space, not on a tree item
  const target = e.target as HTMLElement;
  if (!target.closest('[data-explorer-item]')) {
    clearSelection();
  }
};

const onEmptySpaceDragOver = (e: DragEvent) => {
  if (isDragging.value) {
    e.dataTransfer!.dropEffect = isExternalFileDrag.value ? 'copy' : 'move';
  } else if (e.dataTransfer?.types.includes('Files')) {
    // Accept external file drags even when not yet tracked as dragging
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }
};

const onEmptySpaceDrop = (e: DragEvent) => {
  const target = e.target as HTMLElement;
  if (!target.closest('[data-explorer-item]') && baseDirectory.value) {
    // For external file drags that weren't tracked via tree item dragover
    if (!isDragging.value && e.dataTransfer?.types.includes('Files')) {
      e.preventDefault();
      e.stopPropagation();
      const getPath = window.electronAPI?.fileUtils?.getPathForFile;
      if (getPath && e.dataTransfer.files.length > 0) {
        const paths: string[] = [];
        for (const file of e.dataTransfer.files) {
          const filePath: string = getPath(file);
          if (filePath) paths.push(filePath);
        }
        if (paths.length > 0) {
          send({ type: 'explorer.COPY_FILES', sourcePaths: paths, targetDir: baseDirectory.value });
        }
      }
      return;
    }
    handleDropOnEmptySpace(e, baseDirectory.value);
  }
};

const handleKeydown = (e: KeyboardEvent) => {
  // Don't intercept keyboard events when an input (e.g. rename) is focused
  if (e.target instanceof HTMLInputElement) return;

  // Ctrl+A select all
  if ((e.metaKey || e.ctrlKey) && e.key === 'a') {
    e.preventDefault();
    const allPaths = getFlattenedVisiblePaths();
    toggleSelectAll(allPaths);
    return;
  }

  // Delete or Backspace asks whether to delete the item the keys are on
  if ((e.key === 'Delete' || e.key === 'Backspace') && currentPath.value) {
    e.preventDefault();
    const file = findFile(currentPath.value);
    if (file) confirmDelete(file);
    return;
  }

  // With Cmd or Ctrl, Enter selects the item the keys are on beside the others or takes it out, as a click does
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && currentPath.value) {
    e.preventDefault();
    if (e.repeat) return;
    const path = currentPath.value;
    selectItem(path, getFlattenedVisiblePaths(), e);
    besideSelection.value = path;
    return;
  }

  // Enter to rename selected item
  if (e.key === 'Enter' && selectedPaths.value.length === 1 && currentPath.value === selectedPaths.value[0]) {
    e.preventDefault();
    renameTriggerPath.value = selectedPaths.value[0];
    return;
  }

  // Space opens a file in a preview tab, which pressing it again keeps, as a click and a double click do;
  // it expands or collapses a folder. On a folder's own arrow it presses that
  if (e.key === ' ' && currentPath.value && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault();
    const path = currentPath.value;
    if (findFile(path)?.type === 'directory') {
      send({ type: expandedDirs.value[path] ? 'explorer.COLLAPSE_DIRECTORY' : 'explorer.EXPAND_DIRECTORY', path });
    } else {
      keepFile(path);
      openFile(path);
    }
    return;
  }

  // Escape to clear selection
  if (e.key === 'Escape' && selectedPaths.value.length > 0) {
    e.preventDefault();
    clearSelection();
    return;
  }

  // ArrowRight to expand, ArrowLeft to collapse
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    const selected = currentPath.value;
    if (selected == null || findFile(selected)?.type !== 'directory') return;

    if (e.key === 'ArrowRight' && !expandedDirs.value[selected]) {
      send({ type: 'explorer.EXPAND_DIRECTORY', path: selected });
    } else if (e.key === 'ArrowLeft' && Boolean(expandedDirs.value[selected])) {
      send({ type: 'explorer.COLLAPSE_DIRECTORY', path: selected });
    }
    return;
  }

  // Arrow keys to navigate: with Shift the selection grows and shrinks to where they go, with Cmd or Ctrl it stays
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const paths = getFlattenedVisiblePaths();
    if (paths.length === 0) return;

    const currentIndex = currentPath.value != null ? paths.indexOf(currentPath.value) : -1;

    let nextIndex: number;
    if (e.key === 'ArrowDown') {
      nextIndex = currentIndex === -1 ? 0 : Math.min(currentIndex + 1, paths.length - 1);
    } else {
      nextIndex = currentIndex === -1 ? paths.length - 1 : Math.max(currentIndex - 1, 0);
    }

    if (e.shiftKey) selectTo(paths[nextIndex], paths);
    else if (e.metaKey || e.ctrlKey) besideSelection.value = paths[nextIndex];
    else selectOnly(paths[nextIndex]);
    document.getElementById(treeItemId(paths[nextIndex]))?.scrollIntoView({ block: 'nearest' });
  }
};
</script>
