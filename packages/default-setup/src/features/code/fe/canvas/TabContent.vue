<template>
  <div class="h-full overflow-hidden bg-surface">
    <div v-if="!front" class="flex h-full items-center justify-center">
      <EmptyState :icon="FileCode" title="Open a file from the Explorer to start editing" />
    </div>
    <!-- Its terminal is in the list a moment after the window starts -->
    <TerminalHost v-else-if="front.kind === 'terminal' && terminal" :key="front.id" :terminal-info="terminal" lists-commands />
    <DeletedFileView v-else-if="front.kind === 'deleted'" :file-path="front.path" @close="send({ type: 'CLOSE_TABS', ids: [front.id] })" />
    <ChangeView
      v-else-if="front.kind === 'diff'"
      :id="front.id"
      :key="front.id"
      ref="change"
      :name="nameOf(front)"
      @leave="left = $event"
    />
    <PullRequestChangeView
      v-else-if="front.kind === 'pull-request'"
      :id="front.id"
      :key="front.id"
      ref="change"
      :name="nameOf(front)"
      @leave="left = $event"
    />
    <RichText v-else-if="view === 'rich-text'" :id="front.id" :key="front.id" :name="nameOf(front)" />
    <FilePreview v-else-if="picture" :path="picture.path" :kind="picture.kind" :content="picture.content" />
    <LoadState
      v-else-if="view === 'none' && file"
      :of="{ error: file.data.failure, refresh: () => sendFile({ type: 'READ' }) }"
      :what="nameOf(front)"
    />

    <!-- The text of every open file, which stays while the tab in front holds something else. Not hidden by `v-show`, which
         takes effect after the editor has been laid out for the text it is to show: with no size -->
    <div v-if="hasTexts" class="flex h-full flex-col overflow-hidden" :style="{ display: view === 'text' ? undefined : 'none' }">
      <OtherEncodingNote v-if="file?.data.kind === 'other-encoding' && !file.data.text" />
      <div class="min-h-0 flex-1">
        <TextEditor ref="textEditor" :shown="view === 'text' ? front?.id : undefined" @show="showWhereChangeWas" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue';
import { FileCode } from 'lucide-vue-next';
import EmptyState from '@apackdev/ui/design/EmptyState';
import LoadState from '@apackdev/ui/design/LoadState';
import { useState } from '#generated/fe.ts';
import TerminalHost from '../features/terminal/TerminalHost.vue';
import { nameOf } from '../tabs/tabs.ts';
import ChangeView from './ChangeView.vue';
import DeletedFileView from './DeletedFileView.vue';
import FilePreview from './FilePreview.vue';
import OtherEncodingNote from './OtherEncodingNote.vue';
import PullRequestChangeView from './PullRequestChangeView.vue';
import RichText from './RichText.vue';
import TextEditor from './TextEditor.vue';

/** A longer text is slow to draw as rich text, and is edited as it is written */
const MAX_RICH_TEXT_SIZE = 300 * 1024;

const { state: code, send, child } = useState('code');
const front = computed(() => code.value.data.tabs.tabs.find((tab) => tab.id === code.value.data.tabs.active));
const id = computed(() => front.value?.id ?? '');
const { state: file, send: sendFile } = useState(() => child('file', id.value));
const { state: terminals } = useState(() => child('terminal'));
const terminal = computed(() => terminals.value?.data.terminals.find((one) => one.id === id.value));

/** How the text of the file in front is shown, which is not at all where it isn't read or is no text */
const view = computed(() => {
  const tab = front.value;
  if (!file.value?.data.text) return file.value?.data.kind === 'other-encoding' ? 'text' : 'none';
  return tab?.kind === 'file' && tab.isRichText && file.value.data.size < MAX_RICH_TEXT_SIZE ? 'rich-text' : 'text';
});
const picture = computed(() => {
  const { kind, path, content } = file.value?.data ?? {};
  if (view.value !== 'none' || path === undefined || content === undefined) return undefined;
  return kind === 'image' || kind === 'video' || kind === 'binary' ? { kind, path, content } : undefined;
});
const hasTexts = computed(() => code.value.data.tabs.tabs.some((tab) => tab.kind === 'file'));

const textEditor = useTemplateRef('textEditor');
const change = useTemplateRef('change');
defineExpose({
  /** Monaco's editor of the tab in front, where it has one: for a change, that of the changed text */
  editor: computed(() => change.value?.editor ?? (view.value === 'text' ? textEditor.value?.editor : undefined)),
});

// A file opened from its change is shown where the change was. The change says where that is as it goes, once another tab
// is in front
let left: { path: string; line: number } | undefined;
watch(id, () => {
  left = undefined;
});
function showWhereChangeWas() {
  const editor = textEditor.value?.editor;
  if (editor && left && front.value?.kind === 'file' && front.value.path.endsWith(`/${left.path}`)) {
    editor.setScrollTop(editor.getTopForLineNumber(left.line));
  }
}
</script>
