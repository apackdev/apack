import { h, render } from 'vue';
import { CodeBlock } from '@tiptap/extension-code-block';
import CopyButton from '../../../../design/CopyButton.vue';
import { codeHighlight } from '../../internal/code-highlight.ts';

/** A code block with its colours and a button that copies it, in a wrapper around the <pre>: the text itself stays in <code> */
export const CodeBlockCopy = CodeBlock.extend({
  addProseMirrorPlugins() {
    return [...(this.parent?.() ?? []), codeHighlight(this.name)];
  },
  addNodeView() {
    return ({ node, HTMLAttributes }) => {
      const dom = document.createElement('div');
      dom.className = 'code-block-wrapper group/code';

      const copy = dom.appendChild(document.createElement('div'));
      copy.contentEditable = 'false';
      copy.className =
        'absolute right-1.5 top-1.5 rounded bg-sunken opacity-0 transition-opacity duration-fast group-hover/code:opacity-100 has-[:focus-visible]:opacity-100';
      // The text keeps the focus, and what is selected in it
      copy.addEventListener('mousedown', (event) => event.preventDefault());

      const pre = dom.appendChild(document.createElement('pre'));
      for (const [key, value] of Object.entries(HTMLAttributes)) {
        if (value != null) pre.setAttribute(key, String(value));
      }
      const code = pre.appendChild(document.createElement('code'));
      if (node.attrs.language) code.className = `language-${node.attrs.language}`;

      render(h(CopyButton, { text: () => code.textContent ?? '', label: 'Copy the code', side: 'left' }), copy);

      return {
        dom,
        contentDOM: code,
        // The button is no part of the text: what is pressed in it writes nothing there, and what it draws is nothing typed
        stopEvent: ({ target }) => copy.contains(target as Node),
        ignoreMutation: ({ target }) => !code.contains(target),
        destroy: () => render(null, copy),
      };
    };
  },
});
