import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { getReferenceCategoryDeclarations } from '@apackdev/sdk/fe/references';
import { placeAfter } from '@apackdev/ui/components/tiptap/place-after';

/** What a `#` before the cursor asks for: a category, and once one is named, as in `#pages:`, something that is in it */
export interface ReferenceSuggestionState {
  active: boolean;
  /** Where the `#` is */
  triggerPos: number;
  /** The id of the category that is named */
  category: string | null;
  /** What is typed of a name so far: of a category, or after that of what is in it */
  query: string;
  /** Where the `#` is that was left as text: it stays so, with what is written after it */
  closedAt: number | null;
}

const NONE: ReferenceSuggestionState = { active: false, triggerPos: 0, category: null, query: '', closedAt: null };

export const referenceSuggestionKey = new PluginKey<ReferenceSuggestionState>('referenceSuggestion');

/** What the list says: which category was chosen, or where the `#` is that it was closed for */
type Said = Partial<Pick<ReferenceSuggestionState, 'category' | 'closedAt'>>;

/** Leaves the `#`, and what is typed after it, as text */
export const closeReferences = (state: EditorState): Transaction =>
  state.tr.setMeta(referenceSuggestionKey, { closedAt: referenceSuggestionKey.getState(state)!.triggerPos } satisfies Said);

/** How a category is written after the `#`: `Open threads` as `openthreads:` */
export const writtenCategory = (label: string): string => `${label.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '')}:`;

/** Whether what is typed may be meant for a category */
export const isCategoryMeant = (label: string, query: string): boolean => writtenCategory(label).includes(query.toLowerCase());

/** `chosen` is the category to take where two packs have one of the same name */
function read({ selection: { $head } }: Transaction, chosen: string | null): ReferenceSuggestionState {
  // Code holds text alone
  if ($head.parent.type.spec.code) return NONE;
  const typed = /#([\p{L}\p{N}_:-]*)$/u.exec($head.parent.textBetween(0, $head.parentOffset, undefined, '\uFFFC'));
  if (!typed) return NONE;
  const query = typed[1]!;
  const triggerPos = $head.start() + typed.index;

  const categories = getReferenceCategoryDeclarations();
  const named = categories.filter(({ declaration }) => query.toLowerCase().startsWith(writtenCategory(declaration.label)));
  const category = named.find(({ type }) => type === chosen) ?? named[0];
  if (category) {
    const rest = query.slice(writtenCategory(category.declaration.label).length);
    return { ...NONE, active: true, triggerPos, category: category.type, query: rest };
  }
  return categories.some(({ declaration }) => isCategoryMeant(declaration.label, query))
    ? { ...NONE, active: true, triggerPos, query }
    : NONE;
}

function plugin(editor: Editor): Plugin<ReferenceSuggestionState> {
  return new Plugin<ReferenceSuggestionState>({
    key: referenceSuggestionKey,
    state: {
      init: () => NONE,
      apply(tr, held) {
        if (!editor.isEditable) return NONE;
        const said: Said = tr.getMeta(referenceSuggestionKey) ?? {};
        if (said.closedAt) return { ...NONE, closedAt: said.closedAt };
        if (!tr.docChanged && !tr.selectionSet) return held;
        const closedAt = placeAfter(tr, held.closedAt);
        const next = read(tr, said.category ?? held.category);
        return { ...(next.triggerPos === closedAt ? NONE : next), closedAt };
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
