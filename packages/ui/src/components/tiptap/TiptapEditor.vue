<template>
  <div
    class="tiptap-wrapper"
    :class="[`tiptap-${mode}`, `tiptap-${mode}-${variant}`, $attrs.class]"
    role="presentation"
    @mousedown="onWrapperMouseDown"
    @click="onWrapperClick"
  >
    <template v-if="editor">
      <template v-if="cfg.blockMenu && showGutter">
        <TiptapBlockMenu :editor="editor" />
        <TiptapImageBubbleMenu :editor="editor" @view-image="(src: string) => emit('imageClick', src)" />
      </template>
      <TiptapBubbleMenu v-if="cfg.textBubbleMenu" :editor="editor" />
    </template>
    <p v-if="problem" role="status" class="text-sm text-danger">{{ problem }}</p>
    <editor-content v-else :editor="editor" :class="editorClass" />
    <template v-if="editor">
      <CommandSuggestionPopup
        v-if="cfg.commandSuggestion"
        :editor="editor"
        :commands="commands"
        :note="commandsNote"
        @open="emit('commands-open', $event)"
      />
      <ContributedEditorPopups :editor="editor" :groups="groups" :generation="generation" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { nextTick, watch } from 'vue';
import { EditorContent, type Editor } from '@tiptap/vue-3';
import { createDocument } from '@tiptap/core';
import type { Node } from '@tiptap/pm/model';
import { Selection } from '@tiptap/pm/state';
import { keepSpelling } from '@apackdev/sdk/utils/pure';
import { createExtensions, type TiptapMode, type TiptapVariant } from './extensions.ts';
import { getEditorConfig } from './internal/editor-config.ts';
import { useContributedEditor } from './internal/use-contributed-editor.ts';
import ContributedEditorPopups from './internal/ContributedEditorPopups.vue';
import TiptapBlockMenu from './TiptapBlockMenu.vue';
import CommandSuggestionPopup from './CommandSuggestionPopup.vue';
import { commandSuggestionKey, type SlashCommand } from './extensions/command-suggestion.ts';
import TiptapBubbleMenu from './TiptapBubbleMenu.vue';
import TiptapImageBubbleMenu from './TiptapImageBubbleMenu.vue';
import { createImageHandlers } from './composables/internal/createImageHandlers.ts';
import { createEditorClickHandler, createViewerClickHandler } from './composables/internal/createEditorClickHandler.ts';
import { createKeyboardHandler } from './composables/createEditorKeyboard.ts';
import { createTabExit, TAB_EXIT_HINT } from './composables/internal/tab-exit.ts';
import './tiptap-theme.css';

const props = withDefaults(
  defineProps<{
    mode: TiptapMode;
    variant?: TiptapVariant;
    modelValue?: string;
    placeholder?: string;
    /** What a screen reader calls the text being written: its placeholder, where this isn't given */
    label?: string;
    disabled?: boolean;
    editorClass?: string;
    entityId?: string;
    disableImages?: boolean;
    showGutter?: boolean;
    inHistoryMode?: boolean;
    pauseAvailable?: boolean;
    /** What a message can begin with after a `/`, where messages are written: `mode="input"` */
    commands?: readonly SlashCommand[];
    /** What is said below the list of them: that more are looked for, or which are missing and why */
    commandsNote?: string;
    /** Override navigation for links in the Markdown viewer. */
    openViewerLink?: (href: string) => void;
  }>(),
  {
    variant: 'full',
    modelValue: '',
    placeholder: '',
    label: '',
    disabled: false,
    editorClass: '',
    entityId: undefined,
    disableImages: false,
    showGutter: false,
    inHistoryMode: false,
    pauseAvailable: false,
    commands: () => [],
    commandsNote: undefined,
  },
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
  (e: 'submit'): void;
  (e: 'focusTitle'): void;
  (e: 'history-prev'): void;
  (e: 'history-next'): void;
  (e: 'clearInput'): void;
  (e: 'pause'): void;
  (e: 'open-revert-menu'): void;
  /** The list of commands opens, or closes: while it is open, who has them can look whether there are others by now */
  (e: 'commands-open', isOpen: boolean): void;
  (e: 'imageClick', src: string): void;
}>();

defineOptions({ inheritAttrs: false });

const cfg = getEditorConfig(props.mode, props.variant);

// `click` fires on the lowest common ancestor of the mousedown and mouseup
// targets. Pressing inside the editor content and releasing on a sibling
// like the block-menu `+` or drag handle would otherwise fire this handler
// on the wrapper and scroll to the bottom. Only honor clicks whose gesture
// both started and ended on the wrapper itself.
let wrapperPressed = false;
function onWrapperMouseDown(event: MouseEvent) {
  wrapperPressed = event.target === event.currentTarget;
}
function onWrapperClick(event: MouseEvent) {
  const pressed = wrapperPressed;
  wrapperPressed = false;
  if (!pressed || event.target !== event.currentTarget) return;
  if (!cfg.editable || !editor.value) return;
  editor.value.chain().focus('end').run();
}

/** While the text is changed from here: nobody typed that, so it isn't told */
let isOurs = false;

/**
 * The text as it was given, with what the editor writes it as: it has one spelling for what Markdown has several. What
 * nobody edited is answered as it was given
 */
let given: { source: string; written: string } | undefined;
/** The text as whoever holds it has it: what was last given, or last emitted */
let held = props.modelValue;
/** What was emitted and hasn't come back yet: a holder may give it back late, or only the last of it */
let emitted: string[] = [];

/** What the editor writes for its text. Empty lines at the end aren't part of it: the editor keeps one there itself */
function getMarkdown(e: Pick<Editor, 'storage'> = editor.value!): string {
  return e.storage.markdown.getMarkdown().replace(/(?:(?:^|\n+)&nbsp;)+$/, '');
}

function take(source: string, written: string) {
  given = { source, written };
  held = source;
}

function selectStart(e: { state: import('@tiptap/pm/state').EditorState; view: import('@tiptap/pm/view').EditorView }) {
  const { tr } = e.state;
  tr.setSelection(Selection.atStart(e.state.doc));
  e.view.dispatch(tr);
}

// Set content without recording in undo history so switching to another text can't be undone.
//
// Do NOT call `markdown.parser.parse(content)` here and pass the HTML result
// to setContent. The tiptap-markdown Markdown extension already overrides
// `setContent` to call `parser.parse` internally
// (see node_modules/tiptap-markdown/src/Markdown.js:22-39). A manual pre-parse
// produces an HTML string, which the override then parses as markdown a
// second time — and with `markdownHtml: false` on the chat viewer, markdown-it
// escapes HTML tags into literal text, so the user sees raw `<p>`, `<code>`,
// `<h2>` characters in their streaming bubble. Pass the markdown string
// straight through and let the override handle the single parse.
function resetContent(content: string, resetSelection = false) {
  if (!editor.value) {
    held = content;
    resetDocument();
    return;
  }
  isOurs = true;
  editor.value.chain().setMeta('addToHistory', false).setContent(content).run();
  if (resetSelection) selectStart(editor.value);
  take(content, getMarkdown());
  isOurs = false;
}

/** How many empty lines a document ends with, after its first */
function emptyLinesAtEnd(doc: Node): number {
  let count = 0;
  for (let at = doc.childCount - 1; at > 0 && doc.child(at).type.name === 'paragraph' && doc.child(at).childCount === 0; at--) count++;
  return count;
}

/**
 * Shows a text that changed elsewhere, by what is different in it, so whoever reads or writes in another part of it stays
 * where they are. It isn't theirs to undo.
 */
function showChange(content: string) {
  const { state, view, schema, storage } = editor.value!;
  let next = createDocument(storage.markdown.parser.parse(content), schema);
  // The empty lines at the end stay, and the cursor in them
  for (let missing = emptyLinesAtEnd(state.doc) - emptyLinesAtEnd(next); missing > 0; missing--) {
    next = next.copy(next.content.addToEnd(state.doc.lastChild!));
  }
  const start = state.doc.content.findDiffStart(next.content);
  const end = state.doc.content.findDiffEnd(next.content);
  isOurs = true;
  if (start !== null && end) {
    // Beside something alike, what is the same from the start and what is from the end share a part
    const shared = Math.max(0, start - Math.min(end.a, end.b));
    view.dispatch(state.tr.replace(start, end.a + shared, next.slice(start, end.b + shared)).setMeta('addToHistory', false));
  }
  take(content, getMarkdown());
  isOurs = false;
}

// Build editorProps from composables
const imageHandlers = cfg.editorInteractions
  ? createImageHandlers(
      () => editor.value,
      () => (props.disableImages ? undefined : props.entityId),
    )
  : {};

const clickHandler = cfg.editorInteractions
  ? {
      handleClick: createEditorClickHandler({
        imageClick: (src) => emit('imageClick', src),
      }),
    }
  : cfg.viewerImageClick
    ? {
        handleDOMEvents: {
          click: createViewerClickHandler({ imageClick: (src) => emit('imageClick', src), openLink: props.openViewerLink }),
        },
      }
    : {};

// A suggestion holds Escape, whoever owns it: the editor's own built-ins answer for their keys, and each
// contributed group answers for its own through the predicate it declares. Without the first half Escape
// reaches the chat's handler while the command popup is open, and pauses the turn instead of closing it.
const isSuggestionActive = (view: import('@tiptap/pm/view').EditorView) =>
  commandSuggestionKey.getState(view.state)?.active === true
  || groups.value.some((group) => group.binding.isSuggestionActive?.(view.state));

const tabExit = createTabExit(isSuggestionActive);

const handleKeyDown = createKeyboardHandler({
  cfg,
  getEditor: () => editor.value,
  getInHistoryMode: () => props.inHistoryMode,
  getPauseAvailable: () => props.pauseAvailable,
  getEscapes: tabExit.escapes,
  isSuggestionActive,
  emit: {
    submit: () => emit('submit'),
    focusTitle: () => emit('focusTitle'),
    historyPrev: () => emit('history-prev'),
    historyNext: () => emit('history-next'),
    clearInput: () => emit('clearInput'),
    pause: () => emit('pause'),
    openRevertMenu: () => emit('open-revert-menu'),
  },
});

const { editor, groups, generation, problem, resetDocument } = useContributedEditor((bindings) => ({
  extensions: createExtensions({
    mode: props.mode,
    variant: props.variant,
    placeholder: props.placeholder,
    commands: () => props.commands,
    injectedExtensions: bindings.flatMap((group) => Object.values(group.binding.extensions ?? {})),
  }),
  content: props.modelValue,
  editable: cfg.editable && !props.disabled,
  editorProps: {
    // Text only shown is not a field, which is what an editor calls itself unless told
    attributes: (): Record<string, string> => {
      if (!cfg.editable) return { role: 'none' };
      const label = props.label || props.placeholder;
      return { 'aria-description': TAB_EXIT_HINT, ...(label && { 'aria-label': label }) };
    },
    handleKeyDown,
    ...(cfg.editable && { handleDOMEvents: tabExit.handleDOMEvents }),
    ...clickHandler,
    ...imageHandlers,
  },
  onCreate: ({ editor: e }) => {
    // The first change is where the editor adds its own last line, which nobody typed. The cursor stays: it may have been put
    // somewhere already, as in a file that is opened at a line
    isOurs = true;
    e.view.dispatch(e.state.tr);
    isOurs = false;
  },
  onUpdate: () => {
    if (isOurs) return;
    const written = getMarkdown();
    const md = given && given.source !== given.written ? keepSpelling(given.source, given.written, written) : written;
    if (md === held) return;
    held = md;
    emitted.push(md);
    emit('update:modelValue', md);
  },
}));

// At once, as the page may tell it something before `onCreate`, and its first change adds its own last line
watch(editor, (made) => made && cfg.editable && take(held, getMarkdown(made)), { flush: 'sync' });

// Sync modelValue changes from parent into the editor.
// In viewer mode the editor is read-only — skip the getMarkdown() round-trip
// comparison which can silently skip legitimate updates when the serializer
// normalizes whitespace differently from the source markdown.
watch(
  () => props.modelValue,
  (newVal) => {
    const at = newVal === held ? emitted.length : emitted.indexOf(newVal);
    emitted = at < 0 ? [] : emitted.slice(at + 1);
    if (at >= 0) return;
    if (!editor.value) {
      held = newVal;
      resetDocument();
      return;
    }
    if (!cfg.editable) {
      resetContent(newVal);
      return;
    }
    const written = getMarkdown();
    if (newVal === written) take(newVal, written);
    else showChange(newVal);
  },
);

// Force-reset editor content on entity switch to prevent stale content display
watch(
  () => props.entityId,
  () => {
    emitted = [];
    resetContent(props.modelValue, true);
  },
);

watch(
  () => props.disabled,
  (disabled) => {
    if (editor.value) editor.value.setEditable(!disabled && cfg.editable);
  },
);

/**
 * Puts the keys into the text: at its start, at its end, or where its cursor is. It waits for what is being drawn, as a text
 * that was just made is, and not for the next frame, as Tiptap's own command does: what the user opened in that frame, such
 * as the palette, would lose them to the text and close.
 */
async function focus(at?: 'start' | 'end', { scrollIntoView = true }: { scrollIntoView?: boolean } = {}): Promise<void> {
  await nextTick();
  if (!editor.value) return;
  const { view } = editor.value;
  view.focus();
  const { tr, doc } = view.state;
  if (at) tr.setSelection(at === 'start' ? Selection.atStart(doc) : Selection.atEnd(doc));
  view.dispatch(scrollIntoView ? tr.scrollIntoView() : tr);
}

defineExpose({ editor, focus });
</script>
