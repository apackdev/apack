<template>
  <EditorFrame :create="create" />
</template>

<script setup lang="ts">
import { computed, onScopeDispose, shallowRef, watch } from 'vue';
import type { editor, IDisposable } from 'monaco-editor';
import EditorFrame from '../monaco/EditorFrame.vue';
import type { Monaco } from '../monaco/load.ts';
import { editorOptions } from '../monaco/options.ts';
import { bindModelText, setModelText } from '../monaco/text.ts';

export interface DiffEditorProps {
  original: string;
  modified: string;
  /** A language of Monaco's */
  language?: string;
  /**
   * For a diff shown amid other things: one column, with what was removed above what took its place, and nothing beside
   * the text. Otherwise the two are side by side, where there is room.
   */
  inline?: boolean;
  /** Otherwise the modified text can be typed in */
  readonly?: boolean;
  options?: editor.IDiffEditorOptions;
  /** What a screen reader calls the diff */
  label?: string;
}

const props = withDefaults(defineProps<DiffEditorProps>(), { language: 'plaintext', label: 'Changes' });
const emit = defineEmits<{ 'update:modified': [value: string] }>();

const instance = shallowRef<editor.IStandaloneDiffEditor>();
defineExpose({
  /** Monaco's editor, once it is made */
  editor: instance,
});

const INLINE: editor.IDiffEditorOptions = {
  renderSideBySide: false,
  compactMode: true,
  renderIndicators: false,
  renderMarginRevertIcon: false,
  renderGutterMenu: false,
  renderOverviewRuler: false,
  lineNumbers: 'off',
  glyphMargin: false,
  folding: false,
  lineDecorationsWidth: 12,
};

const options = computed<editor.IDiffEditorConstructionOptions>(() => ({
  ...editorOptions(props),
  ignoreTrimWhitespace: false,
  ...(props.inline ? INLINE : { renderSideBySide: true }),
  ...props.options,
}));

/** An event of a model that Monaco's types leave out */
type WithTokens = { onDidChangeTokens(listener: () => void): IDisposable };

/**
 * In one column Monaco draws what was removed as soon as it has compared the two texts, in the colors it knows by then: none
 * for the first text of a language, and none for any once the theme has changed. It asks whether it knows them all as it
 * learns one, which is always too early (`originalModelTokenizationCompleted` in its `diffEditorViewZones.js`), so they are
 * drawn again from here: a zone that comes and goes has it align the two texts anew.
 */
function colorRemovedLines(diff: editor.IStandaloneDiffEditor, original: editor.ITextModel): () => void {
  let soon: ReturnType<typeof setTimeout> | undefined;
  const learning = (original as editor.ITextModel & WithTokens).onDidChangeTokens(() => {
    clearTimeout(soon);
    soon = setTimeout(() => {
      diff.getOriginalEditor().changeViewZones((zones) => {
        zones.removeZone(zones.addZone({ afterLineNumber: 0, heightInPx: 0, domNode: document.createElement('div') }));
      });
    }, 50);
  });
  return () => {
    clearTimeout(soon);
    learning.dispose();
  };
}

/**
 * Names the text before the change and the one after it, and lets Tab pass the first where it has no place. Monaco drops
 * both names with every change of options that doesn't give them, its own first one among them, and with one column it still
 * has a field for the text before, of no width.
 */
function nameSides({ editor: { EditorOption } }: Monaco, diff: editor.IStandaloneDiffEditor) {
  const [before, after] = [diff.getOriginalEditor(), diff.getModifiedEditor()];
  const hold = (side: editor.ICodeEditor, name: () => string | undefined) => {
    const set = () => {
      const [ariaLabel, tabIndex] = [name(), side.getLayoutInfo().contentWidth > 0 ? 0 : -1];
      if (side.getOption(EditorOption.ariaLabel) !== ariaLabel || side.getOption(EditorOption.tabIndex) !== tabIndex)
        side.updateOptions({ ariaLabel, tabIndex });
    };
    side.onDidChangeConfiguration(set);
    watch(name, set, { immediate: true });
  };
  hold(before, () => `${props.label}: before`);
  hold(after, () => editorOptions(props).ariaLabel);
}

function create(monaco: Monaco, element: HTMLElement) {
  const original = monaco.editor.createModel(props.original, props.language);
  const modified = monaco.editor.createModel(props.modified, props.language);
  const editor = monaco.editor.createDiffEditor(element, options.value);
  editor.setModel({ original, modified });
  editor.revealFirstDiff();
  instance.value = editor;
  nameSides(monaco, editor);
  const stopColoring = colorRemovedLines(editor, original);
  onScopeDispose(() => {
    instance.value = undefined;
    stopColoring();
    // Monaco lets go of the buttons beside a change when the change goes, not when its diff does, and its overview ruler
    // and the layout that is drawn in keep each other. Either one keeps the whole diff in memory.
    const nothing = monaco.editor.createModel('');
    editor.setModel({ original: nothing, modified: nothing });
    editor.updateOptions({ renderOverviewRuler: false });
    editor.dispose();
    for (const model of [original, modified, nothing]) model.dispose();
  });

  watch(
    () => props.original,
    (text) => setModelText(original, text),
  );
  bindModelText(
    modified,
    () => props.modified,
    (text) => emit('update:modified', text),
  );
  watch(
    () => props.language,
    (next) => {
      monaco.editor.setModelLanguage(original, next);
      monaco.editor.setModelLanguage(modified, next);
    },
  );
  watch(options, (next) => editor.updateOptions(next));
}
</script>
