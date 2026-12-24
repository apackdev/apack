import { onBeforeUnmount } from 'vue';
import type { Editor, EditorEvents } from '@tiptap/core';

/** Hears an event of the editor for as long as the component that asks is there */
export function onEditor<Name extends keyof EditorEvents>(editor: Editor, name: Name, handle: (event: EditorEvents[Name]) => void): void {
  const listener = handle as Parameters<typeof editor.on<Name>>[1];
  editor.on(name, listener);
  onBeforeUnmount(() => editor.off(name, listener));
}
