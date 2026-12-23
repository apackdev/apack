<template>
  <EditorFrame :create="create" @keydown="saveByKey" />
</template>

<script setup lang="ts">
import { computed, onScopeDispose, shallowRef, watch } from 'vue';
import type { editor } from 'monaco-editor';
import { matchesHotkey } from '@apackdev/sdk/fe';
import EditorFrame from '../monaco/EditorFrame.vue';
import type { Monaco } from '../monaco/load.ts';
import { editorOptions, SCRIPT_OPTIONS, type EditorOptions } from '../monaco/options.ts';
import { setScriptLibs, type ScriptLibs } from '../monaco/scripts.ts';
import { bindModelText } from '../monaco/text.ts';

export interface CodeEditorProps {
  value: string;
  /** A language of Monaco's. A script needs none. */
  language?: string;
  readonly?: boolean;
  /** Makes the text a script, which may name what these declare (`useDslLibs`) */
  libs?: ScriptLibs;
  options?: EditorOptions;
  /** What a screen reader calls the editor */
  label?: string;
  /** Cmd+S or Ctrl+S in the text. The key is the page's when nothing listens for it here. */
  onSave?: () => void;
}

const props = defineProps<CodeEditorProps>();
const emit = defineEmits<{ 'update:value': [value: string]; 'blur': [] }>();

const instance = shallowRef<editor.IStandaloneCodeEditor>();
defineExpose({
  /** Monaco's editor, once it is made */
  editor: instance,
});

const language = computed(() => (props.libs ? 'typescript' : (props.language ?? 'plaintext')));
const options = computed<EditorOptions>(() => ({ ...editorOptions(props), ...(props.libs && SCRIPT_OPTIONS), ...props.options }));

function create(monaco: Monaco, element: HTMLElement) {
  const model = monaco.editor.createModel(props.value, language.value);
  if (props.libs) setScriptLibs(monaco, model, props.libs);
  const editor = monaco.editor.create(element, { ...options.value, model });
  instance.value = editor;
  onScopeDispose(() => {
    instance.value = undefined;
    editor.dispose();
    model.dispose();
  });

  bindModelText(
    model,
    () => props.value,
    (text) => emit('update:value', text),
  );
  editor.onDidBlurEditorWidget(() => emit('blur'));
  watch(language, (next) => monaco.editor.setModelLanguage(model, next));
  watch(
    () => props.libs,
    (libs) => libs && setScriptLibs(monaco, model, libs),
  );
  watch(options, (next) => editor.updateOptions(next));
}

function saveByKey(event: KeyboardEvent) {
  if (!props.onSave || !matchesHotkey(event, { key: 's', modifiers: ['cmd'] })) return;
  event.preventDefault();
  event.stopPropagation();
  props.onSave();
}
</script>
