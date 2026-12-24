import type { editor } from 'monaco-editor';
import { TAB_EXIT_HINT } from '../components/tiptap/composables/internal/tab-exit.ts';

export type EditorOptions = editor.IEditorOptions & editor.IGlobalEditorOptions;

const COMMON: EditorOptions = {
  automaticLayout: true,
  // Suggestions and hovers reach past the editor, whose edge would cut them off
  fixedOverflowWidgets: true,
  fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
  fontSize: 14,
  lineHeight: 20,
  padding: { top: 12, bottom: 12 },
  wordWrap: 'on',
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  // The wheel goes on to the page around the editor once the text has no further to go
  scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, alwaysConsumeMouseWheel: false },
  overviewRulerLanes: 0,
  overviewRulerBorder: false,
  hideCursorInOverviewRuler: true,
};

/** What is offered while typing. Every kind of text sets all of it, so one editor can go from one kind to the other. */
type Offers = Required<
  Pick<EditorOptions, 'quickSuggestions' | 'suggestOnTriggerCharacters' | 'parameterHints' | 'wordBasedSuggestions' | 'tabCompletion'>
>;

/** For a script: whatever it may name, in its strings too, which name an event, an entity type or a step */
export const SCRIPT_OPTIONS: Offers = {
  quickSuggestions: { other: true, comments: false, strings: true },
  suggestOnTriggerCharacters: true,
  parameterHints: { enabled: true },
  wordBasedSuggestions: 'currentDocument',
  tabCompletion: 'on',
};

/** For a file: nothing until it is asked for, since the app knows little of what the file can name */
export const FILE_OPTIONS: Offers = {
  quickSuggestions: false,
  suggestOnTriggerCharacters: false,
  parameterHints: { enabled: false },
  wordBasedSuggestions: 'currentDocument',
  tabCompletion: 'off',
};

/** What every editor is given. `label` names it to a screen reader. */
export function editorOptions({ readonly = false, label = 'Editor content' }: { readonly?: boolean; label?: string }): EditorOptions {
  return {
    ...COMMON,
    // Tab passes through text that can't be typed in by itself
    ariaLabel: readonly ? label : `${label}. ${TAB_EXIT_HINT}`,
    readOnly: readonly,
    domReadOnly: readonly,
    contextmenu: !readonly,
    selectionHighlight: !readonly,
    occurrencesHighlight: readonly ? 'off' : 'singleFile',
  };
}
