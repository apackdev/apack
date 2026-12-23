import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { getReferenceCategoryDeclarations } from '@apackdev/sdk/fe/references';

/** What a `#` before the cursor asks for: a category, and once one is named, as in `#notes:`, something that is in it */
export interface ReferenceSuggestionState {
  active: boolean;
  /** Where the `#` is */
  triggerPos: number;
  /** The id of the category that is named */
  category: string | null;
  /** What is typed of a name so far: of a category, or after that of what is in it */
  query: string;
}

export const referenceSuggestionKey = new PluginKey<ReferenceSuggestionState>('referenceSuggestion');

const NONE: ReferenceSuggestionState = { active: false, triggerPos: 0, category: null, query: '' };

/** How a category is written after the `#`: `Open threads` as `openthreads:` */
export const writtenCategory = (label: string): string => `${label.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '')}:`;

/** Whether what is typed may be meant for a category */
export const isCategoryMeant = (label: string, query: string): boolean => writtenCategory(label).includes(query.toLowerCase());

function read(tr: Transaction, previous: ReferenceSuggestionState): ReferenceSuggestionState {
  const { $head } = tr.selection;
  // Code holds text alone
  if ($head.parent.type.spec.code) return NONE;
  const typed = /#([\p{L}\p{N}_:-]*)$/u.exec($head.parent.textBetween(0, $head.parentOffset, undefined, '\uFFFC'));
  if (!typed) return NONE;
  const query = typed[1]!;
  const triggerPos = $head.start() + typed.index;

  const categories = getReferenceCategoryDeclarations();
  const named = categories.filter(({ declaration }) => query.toLowerCase().startsWith(writtenCategory(declaration.label)));
  // Two packs may have categories of one name
  const chosen: string | null = tr.getMeta(referenceSuggestionKey) ?? previous.category;
  const category = named.find(({ id }) => id === chosen) ?? named[0];
  if (category) {
    return { active: true, triggerPos, category: category.id, query: query.slice(writtenCategory(category.declaration.label).length) };
  }
  return categories.some(({ declaration }) => isCategoryMeant(declaration.label, query))
    ? { active: true, triggerPos, category: null, query }
    : NONE;
}

function plugin(editor: Editor): Plugin<ReferenceSuggestionState> {
  return new Plugin<ReferenceSuggestionState>({
    key: referenceSuggestionKey,
    state: {
      init: () => NONE,
      apply(tr, previous) {
        if (!editor.isEditable) return NONE;
        return tr.docChanged || tr.selectionSet ? read(tr, previous) : previous;
      },
    },
    props: {
      /** Right after a category, Backspace takes back all of it, which leads to the categories again */
      handleKeyDown(view, event) {
        const { active, triggerPos, category, query } = referenceSuggestionKey.getState(view.state)!;
        if (event.key !== 'Backspace' || !active || category === null || query) return false;
        view.dispatch(view.state.tr.delete(triggerPos + 1, view.state.selection.head));
        return true;
      },
    },
  });
}

/** Suggestions use the host's reference node without owning the stored document schema. */
export const ReferenceSuggestion = Extension.create({
  name: 'referenceSuggestion',

  addProseMirrorPlugins() {
    return [plugin(this.editor)];
  },
});

export default ReferenceSuggestion;
