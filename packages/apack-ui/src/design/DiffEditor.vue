<template>
  <EditorFrame :create="create" />
</template>

<script setup lang="ts">
import { computed, onScopeDispose, shallowRef, watch } from 'vue';
import type { editor } from 'monaco-editor';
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
  originalAriaLabel: `${props.label}: before`,
  ignoreTrimWhitespace: false,
  ...(props.inline ? INLINE : { renderSideBySide: true }),
  ...props.options,
}));

function create(monaco: Monaco, element: HTMLElement) {
  const original = monaco.editor.createModel(props.original, props.language);
  const modified = monaco.editor.createModel(props.modified, props.language);
  const editor = monaco.editor.createDiffEditor(element, options.value);
  editor.setModel({ original, modified });
  editor.revealFirstDiff();
  instance.value = editor;
  onScopeDispose(() => {
    instance.value = undefined;
    // Monaco's overview ruler and the layout it is drawn in each keep the other, and the diff's menus with them, so a
    // diff that ends with its ruler stays in memory
    editor.updateOptions({ renderOverviewRuler: false });
    editor.dispose();
    original.dispose();
    modified.dispose();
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
