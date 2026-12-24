<template>
  <EditorFrame :create="create" />
  <template v-if="made">
    <!-- What a text is read as follows from its file's name, so one that got another name is read in again -->
    <OpenText
      v-for="tab in texts"
      :key="tab.kind === 'file' ? `${tab.id}:${tab.path}` : tab.id"
      :tab="tab"
      :is-in-front="tab.id === shown"
      :monaco="made.monaco"
      :editor="made.editor"
      :show="bringToFront"
    />
  </template>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, shallowRef, watch } from 'vue';
import type { editor } from 'monaco-editor';
import { within } from '@apackdev/state';
import EditorFrame from '@apackdev/ui/monaco/EditorFrame';
import type { Monaco } from '@apackdev/ui/monaco/load';
import { editorOptions, FILE_OPTIONS, SCRIPT_OPTIONS } from '@apackdev/ui/monaco/options';
import { useState } from '#generated/fe.ts';
import { insertConsoleLog } from '../utils/insert-console-log.ts';
import { OpenText, type ShownText } from './open-text.ts';

/** One editor for the text of every tab, each with what was typed, what can be undone and where it was scrolled to */
const props = defineProps<{
  /** The id of the tab in front, when it holds text that is edited here */
  shown: string | undefined;
}>();

const emit = defineEmits<{
  /** The text of the tab in front is in the editor, before it goes to a line it was asked to */
  show: [];
}>();

const { state: code, child } = useState('code');
const { state: git } = useState(() => child('commit'));
const texts = computed(() => code.value.data.tabs.tabs.filter((tab) => tab.kind === 'file' || tab.kind === 'script'));

const made = shallowRef<{ monaco: Monaco; editor: editor.IStandaloneCodeEditor }>();
defineExpose({
  /** Monaco's editor, once it is made */
  editor: computed(() => made.value?.editor),
});

/** Who last changed each line of the file in front, when that was asked for: its path is from the top of the folder */
const blame = computed(() => {
  const asked = git.value && within(git.value, 'open') ? git.value.data.blame : null;
  const front = texts.value.find((tab) => tab.id === props.shown);
  if (!asked || front?.kind !== 'file' || front.path !== `${code.value.data.baseDirectory}/${asked.path}`) return [];
  return asked.lines.map(({ line, author, date, summary, commit }) => ({
    range: { startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: 1 },
    options: {
      before: { content: `${author.slice(0, 14).padEnd(14, ' ')} ${date.slice(0, 10)}`, inlineClassName: 'blame-label' },
      hoverMessage: { value: `${commit.slice(0, 7)} ${summary}` },
    },
  }));
});

/** The text in the editor. Which of them is there is said by the texts themselves, once they are read */
let front: ShownText | undefined;
let blamed: editor.IEditorDecorationsCollection;

function leave(editor: editor.IStandaloneCodeEditor) {
  if (front) front.view = editor.saveViewState();
  front = undefined;
}

function bringToFront(text: ShownText) {
  const { editor } = made.value!;
  leave(editor);
  front = text;
  editor.updateOptions({ ...editorOptions({ readonly: text.isReadOnly }), ...(text.isScript ? SCRIPT_OPTIONS : FILE_OPTIONS) });
  // It may have been hidden until now, with no size to scroll in
  editor.layout();
  editor.setModel(text.model);
  editor.restoreViewState(text.view);
  // What is drawn on a text goes from it as the editor leaves it
  blamed.set(blame.value);
  emit('show');
}

function create(monaco: Monaco, element: HTMLElement) {
  const editor = monaco.editor.create(element, { ...editorOptions({}), model: null });
  // Monaco lists an editor's actions for the whole window, and one that stays listed keeps its editor
  const action = editor.addAction(insertConsoleLog(monaco));
  blamed = editor.createDecorationsCollection();
  made.value = { monaco, editor };
  onScopeDispose(() => {
    made.value = undefined;
    action.dispose();
    editor.dispose();
  });

  watch(blame, (labels) => blamed.set(labels), { flush: 'post' });
  watch(
    () => props.shown,
    (shown) => {
      if (shown !== undefined) return;
      leave(editor);
      editor.setModel(null);
    },
    { flush: 'post' },
  );
}
</script>

<style scoped>
/* A blame label before each line, which Monaco draws: who and when, dim, never part of what is edited */
:deep(.blame-label) {
  color: rgb(var(--fg-subtle));
  font-style: italic;
  margin-right: 1.5em;
}
</style>
