import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { Node } from '@tiptap/pm/model';
import { Extension, type Editor } from '@tiptap/core';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { placeAfter } from '../place-after.ts';

/** What a message can begin with after a `/`, for somebody else to do and not for its reader */
export interface SlashCommand {
  name: string;
  /** What it does, in a line */
  description?: string;
  /** What is typed after its name, which is shown there until something is. Without it that is what the command does */
  usage?: string;
  /** What else tells it from the others: whose it is */
  detail?: string;
}

export interface CommandSuggestionState {
  active: boolean;
  /** What is typed of a name so far */
  query: string;
  selectedCommand: SlashCommand | null;
  /** The one that was selected until its name was changed, which undoing that selects again */
  previousCommand: SlashCommand | null;
  /** Where the `/` is that was left as text: it stays so, with what is written after it */
  closedAt: number | null;
}

/** The `/` trigger is always at ProseMirror position 1 (start of first-paragraph content). */
export const COMMAND_TRIGGER_POS = 1;

const NONE: CommandSuggestionState = { active: false, query: '', selectedCommand: null, previousCommand: null, closedAt: null };

export const commandSuggestionKey = new PluginKey<CommandSuggestionState>('commandSuggestion');

/** Leaves what the message begins with as text */
export const closeCommands = ({ tr }: EditorState): Transaction =>
  tr.setMeta(commandSuggestionKey, { ...NONE, closedAt: COMMAND_TRIGGER_POS });

/** The command a message begins with, and what is written after its name, in Markdown, which would write a name with escapes */
export function commandIn({ state, storage }: Editor): { command: SlashCommand; text: string } | undefined {
  const typed = commandSuggestionKey.getState(state);
  if (!typed?.active || !typed.selectedCommand) return undefined;
  const { selectedCommand: command } = typed;
  const after = state.doc.cut(COMMAND_TRIGGER_POS + `/${command.name}`.length);
  // An empty line is written as a space, and those at the end are the editor's own
  const text = storage.markdown.serializer.serialize(after).replace(/(?:(?:^|\n+)&nbsp;)+$/, '');
  return { command, text: text.trim() };
}

/** The text of a node, with a letter for each thing in it that is no text, so a place in the one is a place in the other */
const textOf = (node: Node) => node.textBetween(0, node.content.size, undefined, '\uFFFC');

/**
 * The command a message begins with. While its first paragraph starts with a `/`:
 *   - the list is open, narrowed by what is typed after the sign (`active && !selectedCommand`)
 *   - a command that was chosen, or typed in full with a space or a press elsewhere after it, is selected
 *     (`selectedCommand`): its name is marked, and what follows is the message. Changing the name opens the list again
 *
 * `/ `, a path, and a name with a space after it that is no command are text. So is what Escape closed, or a press elsewhere
 * where no name was typed in full, until the `/` is deleted or another one begins the message.
 */
function plugin(editor: Editor, commands: () => readonly SlashCommand[]): Plugin<CommandSuggestionState> {
  return new Plugin<CommandSuggestionState>({
    key: commandSuggestionKey,

    state: {
      init: () => NONE,

      apply(tr, held) {
        // What the list says: which command was chosen, or that it was closed
        const said: Partial<CommandSuggestionState> | undefined = tr.getMeta(commandSuggestionKey);
        if (said) return { ...held, ...said };
        if (!editor.isEditable) return NONE;
        if (!tr.docChanged && !tr.selectionSet) return held;

        const prev = { ...held, closedAt: placeAfter(tr, held.closedAt) };
        const inactive = { ...NONE, closedAt: prev.closedAt };

        const first = tr.doc.firstChild;
        // Code holds text alone
        if (!first || first.type.spec.code) return inactive;
        const text = textOf(first).trimStart();
        const triggerPos = COMMAND_TRIGGER_POS + textOf(first).length - text.length;
        if (!text.startsWith('/') || triggerPos === prev.closedAt) return inactive;

        const { $head } = tr.selection;
        const isFirstParagraph = $head.depth === 1 && $head.index(0) === 0;
        if (!isFirstParagraph && !prev.active) return inactive;

        if (prev.active && prev.selectedCommand) {
          if (text.startsWith(`/${prev.selectedCommand.name} `)) return prev;
          return { ...prev, query: text.slice(1).split(' ')[0]!, selectedCommand: null, previousCommand: prev.selectedCommand };
        }

        const query = text.slice(1);
        // A path, as `/Users/foo`. What follows a name may have one
        if (query.split(' ')[0]!.includes('/')) return inactive;
        if (!query.includes(' ')) return { ...prev, active: true, query };

        const isNamed = ({ name }: SlashCommand) => query.startsWith(`${name} `);
        const command = prev.previousCommand && isNamed(prev.previousCommand) ? prev.previousCommand : commands().find(isNamed);
        return command ? { ...prev, active: true, query: '', selectedCommand: command, previousCommand: null } : inactive;
      },
    },

    /** Keeps the `/` at its place: what is blank before it goes, and so does what a paste left blank after a name */
    appendTransaction(transactions, _before, state) {
      const { active, selectedCommand } = commandSuggestionKey.getState(state)!;
      if (!active || !transactions.some((tr) => tr.docChanged)) return null;

      const { doc, tr } = state;
      const text = textOf(doc.firstChild!);
      const end = doc.firstChild!.nodeSize;
      // From the end on, so the places before it are still right
      if (!selectedCommand) {
        if (!textOf(doc).slice(text.length).trim()) tr.delete(end, doc.content.size);
        tr.delete(COMMAND_TRIGGER_POS + text.trimEnd().length, end - 1);
      }
      tr.delete(COMMAND_TRIGGER_POS, COMMAND_TRIGGER_POS + text.length - text.trimStart().length);
      return tr.docChanged ? tr : null;
    },

    props: {
      handleKeyDown(view, event) {
        if (event.key !== 'Escape' || !commandSuggestionKey.getState(view.state)!.active) return false;
        view.dispatch(closeCommands(view.state));
        return true;
      },

      decorations(state) {
        const { active, query, selectedCommand } = commandSuggestionKey.getState(state)!;
        if (!active) return DecorationSet.empty;

        const { doc } = state;
        const written = `/${selectedCommand?.name ?? query}`;
        const decorations = [Decoration.inline(COMMAND_TRIGGER_POS, COMMAND_TRIGGER_POS + written.length, { class: 'command-segment' })];
        // What it asks for, until something is written
        if (selectedCommand && !textOf(doc).slice(written.length).replace(/^\s/, '')) {
          const { usage, description = '' } = selectedCommand;
          const asks = { 'data-command-placeholder': usage ?? description, 'class': 'has-command-placeholder' };
          decorations.push(Decoration.node(0, doc.firstChild!.nodeSize, asks));
        }
        return DecorationSet.create(doc, decorations);
      },
    },
  });
}

export const CommandSuggestion = Extension.create<{ /** The commands there are now */ commands: () => readonly SlashCommand[] }>({
  name: 'commandSuggestion',

  addOptions: () => ({ commands: () => [] }),

  addProseMirrorPlugins() {
    return [plugin(this.editor, this.options.commands)];
  },
});
