import { Editor, type EditorOptions } from '@tiptap/vue-3';
import type { JSONContent } from '@tiptap/core';
import { Selection } from '@tiptap/pm/state';
import { nextTick, onBeforeUnmount, onMounted, shallowRef } from 'vue';
import { textEditorExtensionsRegistry, type TextEditorExtensionsBinding } from '@apackdev/sdk/fe';
import { createLogger } from '@apackdev/sdk/events';

interface SavedDocument {
  document: JSONContent;
  selection: ReturnType<Selection['toJSON']>;
  marks: Record<string, unknown>[] | null;
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
      : item,
  );
}

function extensions(groups: TextEditorExtensionsBinding[]) {
  return groups.flatMap((group) =>
    Object.entries(group.binding.extensions ?? {}).map(
      ([name, extension]) => [`${group.packId}/${group.groupId}/${name}`, extension] as const,
    ),
  );
}

/**
 * Gives the editor the focus the one it replaces had, in the turn of the event loop that took it, so nothing the user
 * types falls between the two. Tiptap's own `focus` command waits for the next frame. What the user went to since keeps
 * it: only the page around the editor holds the focus when what had it was removed.
 */
function takeFocus(editor: Editor) {
  const { dom } = editor.view;
  if (dom.ownerDocument.activeElement?.contains(dom)) editor.view.focus();
}

/** Accepted bindings own executable lifetime; only document data and the user's place in it survive a replacement. */
export function useContributedEditor(options: (groups: TextEditorExtensionsBinding[]) => Partial<EditorOptions>) {
  const editor = shallowRef<Editor>();
  const groups = shallowRef<TextEditorExtensionsBinding[]>([]);
  const generation = shallowRef(0);
  const problem = shallowRef<string>();
  const logger = createLogger('editor-contributions');
  let mounted = false;
  let revision = 0;
  let saved: SavedDocument | undefined;
  /** A replaced editor had the focus and its successor does not have it yet, which another replacement carries on */
  let focusOwed = false;
  let retirement = Promise.resolve();
  let stop: (() => void) | undefined;

  function dispose(value: Editor) {
    try {
      value.destroy();
    } catch (error) {
      logger.error('Editor destruction failed', { error });
      try {
        value.unmount();
      } catch (error) {
        logger.error('Editor view cleanup failed', { error });
      }
      value.removeAllListeners();
    }
  }

  async function refresh(force = false) {
    if (!mounted) return;
    const next = textEditorExtensionsRegistry.getAll();
    const previous = editor.value;
    const currentExtensions = extensions(groups.value);
    const nextExtensions = extensions(next);
    if (
      !force
      && previous
      && currentExtensions.length === nextExtensions.length
      && currentExtensions.every(([id, extension], index) => id === nextExtensions[index][0] && extension === nextExtensions[index][1])
    ) {
      // Popup/predicate replacement does not change the document schema or its history.
      if (
        groups.value.length !== next.length
        || groups.value.some(
          (group, index) =>
            group.packId !== next[index].packId || group.groupId !== next[index].groupId || group.binding !== next[index].binding,
        )
      )
        generation.value++;
      groups.value = next;
      return;
    }
    const attempt = ++revision;
    if (previous) {
      saved = {
        document: previous.getJSON(),
        selection: previous.state.selection.toJSON(),
        marks: previous.state.storedMarks?.map((mark) => mark.toJSON()) ?? null,
      };
      focusOwed ||= previous.isFocused;
    }
    editor.value = undefined;
    groups.value = [];
    generation.value++;
    if (previous)
      retirement = nextTick().then(() => {
        dispose(previous);
      });
    let candidate: Editor | undefined;
    try {
      await retirement;
      if (!mounted || revision !== attempt) return;
      const snapshot = saved;
      const configured = options(next);
      candidate = new Editor({
        ...configured,
        ...(snapshot && { content: '' }),
        onCreate: (event) => {
          if (editor.value === event.editor && !snapshot) configured.onCreate?.(event);
        },
        onUpdate: (event) => {
          if (editor.value === event.editor) configured.onUpdate?.(event);
        },
        onTransaction: (event) => {
          if (editor.value === event.editor) configured.onTransaction?.(event);
        },
      });
      if (snapshot) {
        const document = candidate.schema.nodeFromJSON(snapshot.document);
        document.check();
        if (canonical(document.toJSON()) !== canonical(snapshot.document))
          throw new Error('Replacement schema changes stored document data');
        candidate
          .chain()
          .setMeta('addToHistory', false)
          .setContent(snapshot.document, { emitUpdate: false, errorOnInvalidContent: true })
          .run();
        if (canonical(candidate.getJSON()) !== canonical(snapshot.document))
          throw new Error('Replacement editor changes stored document data');
        const marks = snapshot.marks?.map((mark) => candidate!.schema.markFromJSON(mark)) ?? null;
        if (canonical(marks?.map((mark) => mark.toJSON()) ?? null) !== canonical(snapshot.marks))
          throw new Error('Replacement schema changes pending marks');
        candidate.view.dispatch(
          candidate.state.tr
            .setSelection(Selection.fromJSON(candidate.state.doc, snapshot.selection))
            .setStoredMarks(marks)
            .setMeta('addToHistory', false),
        );
      }
      if (!mounted || revision !== attempt) {
        dispose(candidate);
        return;
      }
      editor.value = candidate;
      groups.value = next;
      saved = undefined;
      problem.value = undefined;
    } catch (error) {
      if (candidate) dispose(candidate);
      if (!mounted || revision !== attempt) return;
      problem.value = saved
        ? "This text needs a pack that's turned off, removed or no longer compatible. Restore the pack to continue editing."
        : "Couldn't load the editor.";
      logger.error('Editor composition failed', { error, owners: next.map((group) => `${group.packId}/${group.groupId}`) });
      return;
    }
    if (!focusOwed) return;
    // `EditorContent` draws the editor in one tick and moves it into the page in the next
    await nextTick();
    await nextTick();
    if (!mounted || revision !== attempt) return;
    focusOwed = false;
    takeFocus(candidate);
  }

  function resetDocument() {
    saved = undefined;
    void refresh(true);
  }

  onMounted(() => {
    mounted = true;
    stop = textEditorExtensionsRegistry.onChanged(() => {
      void refresh();
    });
    void refresh();
  });
  onBeforeUnmount(() => {
    mounted = false;
    revision++;
    stop?.();
    if (editor.value) dispose(editor.value);
    editor.value = undefined;
    groups.value = [];
    saved = undefined;
  });
  return { editor, groups, generation, problem, resetDocument };
}
