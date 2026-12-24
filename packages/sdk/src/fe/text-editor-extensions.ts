// Text editor extension points: a pack contributes tiptap extensions, popups and a suggestion
// predicate through PackFERegistration, and provides extra block items. Pack FE code gets the host's
// copy through @apackdev/sdk/fe.
import type { InjectionKey, Component } from 'vue';
import type { AnyExtension, Editor } from '@tiptap/vue-3';
import type { EditorState } from '@tiptap/pm/state';
import { boundFeHost } from '../runtime/fe-host.ts';
import type { FrontendBinding } from './pack-parts.ts';

export interface BlockItem {
  label: string;
  icon: Component;
  command: (e: Editor) => void;
}

export interface TextEditorExtensions {
  readonly extensions?: Readonly<Record<string, AnyExtension>>;
  readonly popups?: Readonly<Record<string, Component>>;
  readonly isSuggestionActive?: (state: EditorState) => boolean;
}

/** What one pack adds to one kind of text editor, by the name the pack gives it */
export interface TextEditorExtensionsBinding extends FrontendBinding<TextEditorExtensions> {
  readonly groupId: string;
}

export const EXTRA_BLOCK_ITEMS_KEY: InjectionKey<BlockItem[]> = Symbol('extraBlockItems');

// The text editor extensions the renderer's registered pack frontends contribute
export const textEditorExtensionsRegistry = {
  getAll(): TextEditorExtensionsBinding[] {
    return boundFeHost().packs.textEditor();
  },
  /** Observe committed frontend changes; reread bindings and compare their identities. */
  onChanged(listener: () => void): () => void {
    return boundFeHost().packs.onChanged(listener);
  },
};
