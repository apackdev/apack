<template>
  <div class="flex flex-col h-full">
    <!-- Tabs -->
    <Tabs
      :tabs="openFiles"
      :active-tab-path="activeFilePath"
      :base-directory="baseDirectory"
      :tab-groups="tabGroups"
      @select="selectFile"
      @close="closeFile"
      @reorder="(fromIndex, toIndex) => $emit('reorder', fromIndex, toIndex)"
      @reveal-in-explorer="(path) => $emit('reveal-in-explorer', path)"
      @pin-tab="(path) => $emit('pin-tab', path)"
      @unpin-tab="(path) => $emit('unpin-tab', path)"
      @pin-tab-at="(path, targetPath, side) => $emit('pin-tab-at', path, targetPath, side)"
      @unpin-tab-at="(path, targetPath, side) => $emit('unpin-tab-at', path, targetPath, side)"
      @create-group="(name, tabPaths) => $emit('create-group', name, tabPaths)"
      @rename-group="(groupId, name) => $emit('rename-group', groupId, name)"
      @change-group-color="(groupId, color) => $emit('change-group-color', groupId, color)"
      @delete-group="(groupId) => $emit('delete-group', groupId)"
      @toggle-group-collapse="(groupId) => $emit('toggle-group-collapse', groupId)"
      @add-tab-to-group="(tabPath, groupId) => $emit('add-tab-to-group', tabPath, groupId)"
      @add-tab-to-group-at="(path, groupId, targetPath, side) => $emit('add-tab-to-group-at', path, groupId, targetPath, side)"
      @remove-tab-from-group="(path) => $emit('remove-tab-from-group', path)"
      @ungroup-all="(groupId) => $emit('ungroup-all', groupId)"
      @close-all-in-group="(groupId) => $emit('close-all-in-group', groupId)"
      @pin-group="(groupId) => $emit('pin-group', groupId)"
      @unpin-group="(groupId) => $emit('unpin-group', groupId)"
      @rename-terminal="(path, customTitle) => $emit('rename-terminal', path, customTitle)"
      @kill-terminal="(path) => $emit('kill-terminal', path)"
      @move-to-panel="(path) => $emit('move-to-panel', path)"
      @promote-preview="(path) => $emit('promote-preview', path)"
    />

    <!-- Editor -->
    <div class="relative flex-1 min-h-0 bg-neutral-900">
      <div v-if="openFiles.length === 0" class="absolute inset-0 flex items-center justify-center">
        <div class="text-center">
          <FileCode class="w-16 h-16 mx-auto mb-4 text-neutral-600" />
          <p class="text-neutral-400">Open a file from the explorer to start editing</p>
        </div>
      </div>

      <div v-else-if="activeFile" class="absolute inset-0 overflow-hidden">
        <!-- Terminal view -->
        <div v-show="isTerminal(activeFile)" class="h-full overflow-hidden">
          <TerminalView
            v-if="isTerminal(activeFile)"
            :key="activeFile.terminalInfo.id"
            :terminal-info="activeFile.terminalInfo"
            @kill-terminal="$emit('kill-terminal', activeFile!.path)"
            @restart-terminal="$emit('restart-terminal', activeFile!.path)"
            class="h-full"
          />
        </div>

        <!-- Image preview -->
        <div v-if="isImage(activeFile) && !imageDiff" class="flex items-center justify-center h-full overflow-auto bg-neutral-950 p-4">
          <img :src="activeFile.content" :alt="activeFile.path.split('/').pop()" class="max-w-full max-h-full object-contain" />
        </div>

        <!-- Video player (native formats) -->
        <div v-show="isVideoFile(activeFile) && isNativeVideo" class="flex items-center justify-center h-full bg-neutral-950">
          <VideoPlayer v-if="isVideoFile(activeFile) && isNativeVideo" :key="activeFile.path" :file-path="activeFile.path" />
        </div>

        <!-- Unsupported video format fallback -->
        <div
          v-show="isVideoFile(activeFile) && !isNativeVideo"
          class="h-full flex items-center justify-center"
          style="background: rgb(var(--surface))"
        >
          <div v-if="isVideoFile(activeFile) && !isNativeVideo" class="text-center">
            <VideoIcon class="w-12 h-12 mx-auto mb-3 text-neutral-600" />
            <p class="text-neutral-400 text-sm">This video format is not supported for in-app playback</p>
            <p class="text-neutral-600 text-xs mt-1">{{ activeFile.path.split('/').pop() }}</p>
            <button
              @click="openVideoExternal"
              class="mt-4 px-4 py-1.5 text-sm rounded bg-neutral-700 hover:bg-neutral-600 text-neutral-200 transition-colors"
            >
              Open in Video Player
            </button>
          </div>
        </div>

        <!-- Image diff side-by-side view -->
        <div v-if="imageDiff" class="h-full flex" style="background: rgb(var(--surface))">
          <div class="flex-1 min-w-0 flex flex-col border-r border-neutral-700">
            <div class="text-neutral-500 text-xs px-3 py-1.5 border-b border-neutral-800 shrink-0">Original</div>
            <div class="flex-1 min-h-0 overflow-auto flex items-center justify-center p-6">
              <img
                v-if="imageDiff.originalContent"
                :src="imageDiff.originalContent"
                alt="Original image"
                class="max-w-full max-h-full object-contain"
              />
              <span v-else class="text-neutral-500 text-sm italic">File added</span>
            </div>
          </div>
          <div class="flex-1 min-w-0 flex flex-col">
            <div class="text-neutral-500 text-xs px-3 py-1.5 border-b border-neutral-800 shrink-0">Modified</div>
            <div class="flex-1 min-h-0 overflow-auto flex items-center justify-center p-6">
              <img
                v-if="imageDiff.modifiedContent"
                :src="imageDiff.modifiedContent"
                alt="Modified image"
                class="max-w-full max-h-full object-contain"
              />
              <span v-else class="text-neutral-500 text-sm italic">File deleted</span>
            </div>
          </div>
        </div>

        <!-- Deleted file view -->
        <div v-if="deletedFilePath" class="h-full">
          <DeletedFileView :file-path="deletedFilePath" @close="closeFile(activeFilePath!)" />
        </div>

        <!-- Binary file info -->
        <div v-else-if="isBinaryFile" class="h-full flex items-center justify-center" style="background: rgb(var(--surface))">
          <div class="text-center">
            <FileWarning class="w-12 h-12 mx-auto mb-3 text-neutral-600" />
            <p class="text-neutral-400 text-sm">This is a binary file and cannot be displayed</p>
            <p class="text-neutral-600 text-xs mt-1">{{ activeFile?.path.split('/').pop() }}</p>
          </div>
        </div>

        <!-- Rich text editor for markdown files -->
        <div v-show="isRichText(activeFile)" class="h-full overflow-auto file-rich-text" style="background: rgb(var(--surface))">
          <TiptapEditor
            ref="tiptapEditorRef"
            v-if="isRichText(activeFile)"
            :key="activeFile.path"
            mode="editor"
            show-gutter
            :model-value="activeFile.content"
            @update:model-value="handleContentChange"
            @vue:mounted="emit('editorReady')"
            class="h-full p-4 ml-2"
          />
        </div>

        <ConflictView
          v-if="activeConflict"
          :path="activeDiff!.path"
          :conflict="activeConflict"
          @resolve="(side) => emit('resolveConflict', activeDiff!.path, side)"
        />
        <!-- The text of every open file, action and prompt, which stays while the tab in front holds something else -->
        <div v-show="isText(activeFile)" class="flex h-full flex-col overflow-hidden">
          <OtherEncodingNote v-if="isOtherEncoding(activeFile)" />
          <div class="min-h-0 flex-1">
            <TextEditor
              v-if="textTabs.length > 0"
              ref="textEditor"
              :tabs="textTabs"
              :shown="isText(activeFile) ? activeFile.path : undefined"
              :blame="blameLabels"
              @change="(path, content) => emit('contentChange', path, content)"
              @show="textShown"
            />
          </div>
        </div>
        <div v-if="textDiff" class="h-full overflow-hidden flex flex-col">
          <OtherEncodingNote v-if="isOtherEncoding(activeFile)" />
          <DiffHunkBar
            v-if="diffHunks.length > 0"
            :hunks="diffHunks"
            :staged="textDiff.staged"
            :unsaved="'modified' in activeFile && activeFile.modified === true"
            :busy="isApplyingHunk === true"
            @reveal="(line) => getEditor()?.revealLineInCenter(line)"
            @apply="(hunk) => emit('applyHunk', textDiff!.path, textDiff!.staged, hunk.id)"
          />
          <!-- The editor's own box: its line-number layer is taller than it and slides upward as it scrolls, and
               would be drawn over the bar above without something to clip it -->
          <div class="flex-1 min-h-0 overflow-hidden">
            <DiffEditor
              ref="diffEditor"
              :key="activeFile.path"
              :original="textDiff.originalContent ?? ''"
              :modified="isEditableDiff(activeFile) ? activeFile.content : (textDiff.modifiedContent ?? '')"
              :language="getLanguageFromPath(textDiff.path)"
              :readonly="!isEditableDiff(activeFile)"
              :options="{ wordWrap: 'off' }"
              @update:modified="handleContentChange"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { within } from '@apackdev/state';
import { computed, ref, useTemplateRef, watch } from 'vue';
import { FileCode, FileWarning, Video as VideoIcon } from 'lucide-vue-next';
import TextEditor, { type TextTab } from './TextEditor.vue';
import TerminalView from './TerminalView.vue';
import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';
import DiffEditor from '@apackdev/ui/design/DiffEditor';
import { getLanguageFromPath } from '@apackdev/ui/monaco/languages';
import DeletedFileView from './DeletedFileView.vue';
import OtherEncodingNote from './OtherEncodingNote.vue';
import DiffHunkBar from './DiffHunkBar.vue';
import ConflictView from './ConflictView.vue';
import VideoPlayer from './VideoPlayer.vue';
import Tabs from './Tabs.vue';
import { isEditableDiff, type OpenFile, type TerminalTab, type TabGroup } from '#features/code/fe/state.ts';
import { nativeVideoExtensions } from '#features/code/fe/utils/file-icons.ts';
import type { TabGroupColor } from '@apackdev/sdk/fe';
import type { ActionTab } from '#features/code/fe/features/actions/state.ts';
import type { PromptTab } from '#features/code/fe/features/prompts/state.ts';
import { useState } from '#generated/fe.ts';

// Props
const props = defineProps<{
  openFiles: readonly (OpenFile | TerminalTab | ActionTab | PromptTab)[];
  activeFilePath: string | null;
  baseDirectory?: string;
  tabGroups: readonly TabGroup[];
  /** Whether git was asked to stage or unstage one piece of a change and has not answered */
  isApplyingHunk?: boolean;
  /** The pieces staged or unstaged since the open diff was read, which it still lists */
  appliedHunks?: string[];
}>();

// Emits
const emit = defineEmits<{
  selectFile: [path: string];
  closeFile: [path: string];
  contentChange: [path: string, content: string];
  reorder: [fromIndex: number, toIndex: number];
  'reveal-in-explorer': [path: string];
  'pin-tab': [path: string];
  'unpin-tab': [path: string];
  'pin-tab-at': [path: string, targetPath: string, side: 'left' | 'right'];
  'unpin-tab-at': [path: string, targetPath: string, side: 'left' | 'right'];
  'create-group': [name: string, tabPaths: string[]];
  'rename-group': [groupId: string, name: string];
  'change-group-color': [groupId: string, color: TabGroupColor];
  'delete-group': [groupId: string];
  'toggle-group-collapse': [groupId: string];
  'add-tab-to-group': [tabPath: string, groupId: string];
  'add-tab-to-group-at': [path: string, groupId: string, targetPath: string, side: 'left' | 'right'];
  'remove-tab-from-group': [path: string];
  'ungroup-all': [groupId: string];
  'close-all-in-group': [groupId: string];
  'pin-group': [groupId: string];
  'unpin-group': [groupId: string];
  'rename-terminal': [path: string, customTitle: string];
  'kill-terminal': [path: string];
  'move-to-panel': [path: string];
  'restart-terminal': [path: string];
  'promote-preview': [path: string];
  /** The editor of the tab in front is there, where a line of it can be gone to */
  editorReady: [];
  applyHunk: [path: string, staged: boolean, hunk: string];
  resolveConflict: [path: string, side: 'ours' | 'theirs'];
}>();

// Helper to check if a file is a terminal
const isTerminal = (file: OpenFile | TerminalTab | ActionTab | PromptTab): file is TerminalTab => {
  return 'isTerminal' in file && file.isTerminal === true;
};

// Helper to check if a file is an image
const isImage = (file: OpenFile | TerminalTab | ActionTab | PromptTab): boolean => {
  return 'isImage' in file && file.isImage === true;
};

// Helper to check if a file is a video
const isVideoFile = (file: OpenFile | TerminalTab | ActionTab | PromptTab): boolean => {
  return 'isVideo' in file && file.isVideo === true;
};

// Check if the active video file uses a Chromium-native format
const isNativeVideo = computed(() => {
  if (!activeFile.value || !isVideoFile(activeFile.value)) return false;
  const ext = activeFile.value.path.split('.').pop()?.toLowerCase() || '';
  return nativeVideoExtensions.includes(ext);
});

/** Whether a tab's file is text that is not UTF-8, which is only read */
const isOtherEncoding = (file: OpenFile | TerminalTab | ActionTab | PromptTab): boolean =>
  'isOtherEncoding' in file && file.isOtherEncoding === true;

// Helper to check if a file should use rich text editor
const isRichText = (file: OpenFile | TerminalTab | ActionTab | PromptTab): boolean => {
  return 'isRichText' in file && file.isRichText === true;
};

// Helper to check if file is binary
const isBinaryFile = computed(() => {
  return activeFile.value && 'isBinary' in activeFile.value && activeFile.value.isBinary === true;
});

// The file a deleted file's placeholder stands for
const deletedFilePath = computed(() =>
  activeFile.value && 'deletedFilePath' in activeFile.value ? activeFile.value.deletedFilePath : undefined,
);

// Who last changed each line of the file shown, when blame was asked for it: its path is from the top of the folder
const { child } = useState('code');
const { state: git } = useState(() => child('commit'));
const blameLabels = computed(() => {
  const asked = git.value && within(git.value, 'open') ? git.value.data.blame : null;
  const base = props.baseDirectory;
  if (!asked || !props.activeFilePath || !base || props.activeFilePath !== `${base}/${asked.path}`) return undefined;
  return asked.lines.map(({ line, author, date, summary, commit }) => ({
    line,
    label: `${author.slice(0, 14).padEnd(14, ' ')} ${date.slice(0, 10)}`,
    title: `${commit.slice(0, 7)} ${summary}`,
  }));
});

// Computed
const activeFile = computed(() => props.openFiles.find((f) => f.path === props.activeFilePath));

/** Whether a tab holds text: a file's, an action's or a prompt's. A diff is drawn in an editor of its own. */
const isText = (file: (typeof props.openFiles)[number]): boolean =>
  !isTerminal(file)
  && !file.isDiff
  && !isImage(file)
  && !isVideoFile(file)
  && !isRichText(file)
  && !('isBinary' in file && file.isBinary)
  && !('deletedFilePath' in file && file.deletedFilePath);

const textTabs = computed(() =>
  props.openFiles.filter(isText).map((file): TextTab => {
    const { path, content } = file;
    if ('isAction' in file) return { path, content, script: { type: 'action', params: file.actionEntity.input } };
    if ('isPrompt' in file) return { path, content, script: { type: 'prompt', params: file.promptEntity.inputs } };
    return { path, content, isReadOnly: isOtherEncoding(file) };
  }),
);

/** The diff the active tab shows: of two texts, of two images, or of a conflicted file, whose three sides are shown instead */
const activeDiff = computed(() => {
  const file = activeFile.value;
  return file && 'gitDiff' in file && file.isDiff ? (file.gitDiff ?? null) : null;
});
const activeConflict = computed(() => activeDiff.value?.conflict ?? null);
const imageDiff = computed(() => (activeDiff.value?.isImage ? activeDiff.value : null));
const textDiff = computed(() => (activeConflict.value || imageDiff.value ? null : activeDiff.value));
/** The pieces of the diff that can be staged one at a time */
const diffHunks = computed(() => (activeDiff.value?.hunks ?? []).filter((hunk) => !props.appliedHunks?.includes(hunk.id)));

// Event handlers
const selectFile = (path: string) => {
  emit('selectFile', path);
};

const closeFile = (path: string) => {
  emit('closeFile', path);
};

const handleContentChange = (value: string) => {
  if (props.activeFilePath) {
    emit('contentChange', props.activeFilePath, value);
  }
};

const openVideoExternal = () => {
  if (activeFile.value) {
    window.electronAPI?.shell.openPath(activeFile.value.path);
  }
};

const textEditor = useTemplateRef('textEditor');
const diffEditor = useTemplateRef('diffEditor');
const tiptapEditorRef = ref<InstanceType<typeof TiptapEditor>>();

/** Monaco's editor of the tab in front, when it has one: for a diff, the one of the changed text */
const getEditor = () => (textDiff.value ? diffEditor.value?.editor?.getModifiedEditor() : textEditor.value?.editor);
watch(
  () => diffEditor.value?.editor,
  (shown) => shown && emit('editorReady'),
);

// A file opened from its diff is shown where the diff was, which is asked of its editor while it is still drawn
let leftDiff: { path: string; line: number } | undefined;
watch([() => props.activeFilePath, () => textDiff.value?.path], ([path], [before, diff]) => {
  if (path === before) return;
  const line = diffEditor.value?.editor?.getModifiedEditor().getVisibleRanges()[0]?.startLineNumber;
  leftDiff = diff !== undefined && line !== undefined ? { path: diff, line } : undefined;
});
function textShown() {
  const editor = textEditor.value?.editor;
  if (editor && leftDiff && props.activeFilePath?.endsWith(`/${leftDiff.path}`)) {
    editor.setScrollTop(editor.getTopForLineNumber(leftDiff.line));
  }
  emit('editorReady');
}

defineExpose({
  getEditor,
  getTiptapEditor: () => tiptapEditorRef.value?.editor,
  isActiveFileRichText: () => (activeFile.value ? isRichText(activeFile.value) : false),
});
</script>

<style>
.file-rich-text .tiptap-editor .ProseMirror {
  padding-left: 2.4rem;
}

.file-rich-text .tiptap-editor .block-drop-indicator {
  left: 2.4rem;
}
</style>
