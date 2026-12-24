import Paragraph from '@tiptap/extension-paragraph';
import type { MarkdownNodeSpec } from 'tiptap-markdown';

// Empty paragraphs serialize as &nbsp; so they survive markdown round-trip
export const EmptyLinePreserver = Paragraph.extend({
  addStorage() {
    return {
      markdown: {
        serialize(state, node) {
          if (node.childCount === 0) state.write('&nbsp;');
          else state.renderInline(node);
          state.closeBlock(node);
        },
        parse: {},
      } satisfies MarkdownNodeSpec,
    };
  },

  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      // One at the very start has nothing before it to be joined with, so it would stay there for good
      Backspace: ({ editor }) => {
        const { doc, selection } = editor.state;
        const first = doc.firstChild;
        if (!selection.empty || selection.from !== 1 || doc.childCount < 2) return false;
        if (first?.type.name !== this.name || first.childCount > 0) return false;
        return editor.commands.deleteRange({ from: 0, to: first.nodeSize });
      },
    };
  },
});
