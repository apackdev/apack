import { shallowRef, type ShallowRef } from 'vue';
import type { Editor } from '@tiptap/core';
import type { PluginKey } from '@tiptap/pm/state';
import { onEditor } from '../internal/on-editor.ts';

/** What a plugin of the editor holds, as of its last change: the editor's own `state` tells a component two frames later */
export function useExtensionState<State>(editor: Editor, key: PluginKey<State>): Readonly<ShallowRef<State>> {
  const read = () => key.getState(editor.state)!;
  const state = shallowRef(read()) as ShallowRef<State>;
  onEditor(editor, 'transaction', () => (state.value = read()));
  return state;
}
