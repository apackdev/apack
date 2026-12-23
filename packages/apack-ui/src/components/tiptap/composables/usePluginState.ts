import { shallowRef, type ShallowRef } from 'vue';
import type { Editor } from '@tiptap/core';
import type { PluginKey } from '@tiptap/pm/state';
import { onEditor } from '../internal/on-editor.ts';

/** What a plugin of the editor holds, as of its last change: the editor's own `state` tells a component two frames later */
export function usePluginState<State>(editor: Editor, key: PluginKey<State>): Readonly<ShallowRef<State>> {
  const state = shallowRef(key.getState(editor.state)!);
  onEditor(editor, 'transaction', () => (state.value = key.getState(editor.state)!));
  return state;
}
