<template>
  <EditorFrame :create="create" />
</template>

<script setup lang="ts">
import { effectScope, getCurrentScope, onScopeDispose, shallowRef, watch, type EffectScope } from 'vue';
import type { editor } from 'monaco-editor';
import EditorFrame from '@apackdev/ui/monaco/EditorFrame';
import { getLanguageFromPath } from '@apackdev/ui/monaco/languages';
import type { Monaco } from '@apackdev/ui/monaco/load';
import { editorOptions, FILE_OPTIONS, SCRIPT_OPTIONS } from '@apackdev/ui/monaco/options';
import { setScriptLibs, useDslLibs, type ScriptParams } from '@apackdev/ui/monaco/scripts';
import { bindModelText } from '@apackdev/ui/monaco/text';
import { insertConsoleLog } from '../utils/insert-console-log.ts';

/** A tab whose text is edited here */
export interface TextTab {
  path: string;
  content: string;
  /** What the text is a script of, when it is one, and the parameters it is given */
  script?: { type: string; params?: ScriptParams };
  /** Whether nothing can be typed into it */
  isReadOnly?: boolean;
}

/**
 * One editor for the text of every tab. A text is read into it the first time its tab is shown, and stays until the tab
 * closes, with what was typed, what can be undone and where it was scrolled to.
 */
const props = defineProps<{
  tabs: readonly TextTab[];
  /** The path of the tab in front, when it holds text */
  shown?: string;
  /** Who last changed each line of the tab in front, drawn before it: by line from 1 */
  blame?: { line: number; label: string; title: string }[];
}>();

const emit = defineEmits<{
  change: [path: string, content: string];
  /** The tab in front is in the editor, where a line of it can be gone to */
  show: [];
}>();

const instance = shallowRef<editor.IStandaloneCodeEditor>();
defineExpose({
  /** Monaco's editor, once it is made */
  editor: instance,
});

const tabAt = (path: string | undefined) => props.tabs.find((tab) => tab.path === path);

function create(monaco: Monaco, element: HTMLElement) {
  const frame = getCurrentScope()!;
  const editor = monaco.editor.create(element, { ...editorOptions({}), model: null });
  // Monaco lists an editor's actions for the whole window, and one that stays listed keeps its editor
  const action = editor.addAction(insertConsoleLog(monaco));
  instance.value = editor;
  onScopeDispose(() => {
    instance.value = undefined;
    action.dispose();
    editor.dispose();
  });

  interface Text {
    model: editor.ITextModel;
    /** Where it was left */
    view: editor.ICodeEditorViewState | null;
    scope: EffectScope;
  }
  const texts = new Map<string, Text>();
  let front: string | undefined;

  // What is drawn on a text goes from it as the editor leaves it
  const blamed = editor.createDecorationsCollection();
  const drawBlame = () =>
    blamed.set(
      (props.blame ?? []).map(({ line, label, title }) => ({
        range: { startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: 1 },
        options: { before: { content: label, inlineClassName: 'blame-label' }, hoverMessage: { value: title } },
      })),
    );

  function read({ path, content, script }: TextTab): Text {
    // Within the frame's own scope, so that a text goes after the editor does
    const scope = frame.run(() => effectScope())!;
    const model = monaco.editor.createModel(content, script ? 'typescript' : getLanguageFromPath(path), monaco.Uri.file(path));
    scope.run(() => {
      onScopeDispose(() => model.dispose());
      bindModelText(
        model,
        () => tabAt(path)?.content ?? model.getValue(),
        (text) => emit('change', path, text),
      );
      if (!script) return;
      const libs = useDslLibs(script.type, () => tabAt(path)?.script?.params);
      watch(libs, (declared) => setScriptLibs(monaco, model, declared), { immediate: true });
    });
    return { model, view: null, scope };
  }

  function bringToFront(path: string | undefined) {
    const left = texts.get(front ?? '');
    if (left) left.view = editor.saveViewState();
    front = path;
    const tab = tabAt(path);
    if (!tab) {
      editor.setModel(null);
      return;
    }
    const text = texts.get(tab.path) ?? read(tab);
    texts.set(tab.path, text);
    editor.updateOptions(tab.script ? SCRIPT_OPTIONS : FILE_OPTIONS);
    // It may have been hidden until now, with no size to scroll in
    editor.layout();
    editor.setModel(text.model);
    editor.restoreViewState(text.view);
    drawBlame();
    emit('show');
  }

  watch(
    [() => props.shown, () => props.tabs],
    ([shown, tabs]) => {
      if (shown !== front) bringToFront(shown);
      for (const [path, text] of texts) {
        if (tabs.some((tab) => tab.path === path)) continue;
        text.scope.stop();
        texts.delete(path);
      }
    },
    { immediate: true, flush: 'post' },
  );
  watch(() => props.blame, drawBlame, { flush: 'post' });
  watch(
    () => tabAt(props.shown)?.isReadOnly === true,
    (readonly) => editor.updateOptions(editorOptions({ readonly })),
    { immediate: true },
  );
}
</script>

<style>
/* A blame label before each line: who and when, dim, never part of what is edited */
.blame-label {
  color: rgb(var(--fg-subtle));
  font-style: italic;
  margin-right: 1.5em;
}
</style>
