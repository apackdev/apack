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
});
