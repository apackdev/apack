import { Extension } from '@tiptap/core';
import type { MarkdownNodeSpec } from 'tiptap-markdown';

/** The parsers that have the rules: every extension's `setup` runs again each time one parses */
const fixed = new WeakSet<object>();

export const MarkdownParseFixes = Extension.create({
  name: 'markdownParseFixes',
  addStorage() {
    return {
      markdown: {
        parse: {
          setup(markdownit) {
            if (fixed.has(markdownit)) return;
            fixed.add(markdownit);

            markdownit.core.ruler.after('block', 'fix-empty-task-items', (state) => {
              for (const token of state.tokens) {
                if (token.type === 'inline' && /^\[[ xX]\]$/.test(token.content)) {
                  token.content += ' ';
                }
              }
            });

            // Convert &nbsp;-only paragraphs back to empty paragraphs
            markdownit.core.ruler.push('strip-nbsp-empty-lines', (state) => {
              for (const token of state.tokens) {
                if (token.type === 'inline' && token.content === '\u00a0') {
                  token.content = '';
                  token.children = [];
                }
              }
            });

            // Don't render backtick-space content as inline code (e.g. ` text`)
            markdownit.core.ruler.push('no-spaced-code-inline', (state) => {
              for (const token of state.tokens) {
                if (token.type !== 'inline' || !token.children) continue;
                for (const child of token.children) {
                  if (child.type === 'code_inline' && child.content.startsWith(' ')) {
                    Object.assign(child, { type: 'text', tag: '', markup: '', content: `\`${child.content}\`` });
                  }
                }
              }
            });
          },
        },
      } satisfies Pick<MarkdownNodeSpec, 'parse'>,
    };
  },
});
