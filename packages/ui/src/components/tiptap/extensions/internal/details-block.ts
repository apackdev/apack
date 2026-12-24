import { h, render } from 'vue';
import Details, { DetailsSummary, DetailsContent } from '@tiptap/extension-details';
import { mergeAttributes, InputRule } from '@tiptap/core';
import { Selection } from '@tiptap/pm/state';
import type { MarkdownNodeSpec } from 'tiptap-markdown';
import { ChevronDown, ChevronRight } from 'lucide-vue-next';
import IconButton from '../../../../design/IconButton.vue';

function applyAttributes(dom: HTMLElement, ...sources: Record<string, unknown>[]) {
  for (const [key, value] of Object.entries(mergeAttributes(...sources))) {
    dom.setAttribute(key, value);
  }
}

export const DetailsBlockSummary = DetailsSummary.extend({
  addStorage() {
    return {
      markdown: {
        serialize(state, node) {
          state.write('<summary>');
          state.renderInline(node);
          state.write('</summary>');
          state.closeBlock(node);
        },
        parse: {},
      } satisfies MarkdownNodeSpec,
    };
  },
});

export const DetailsBlockContent = DetailsContent.extend({
  // CSS handles visibility via parent's is-open class, so remove default hidden attribute
  addNodeView() {
    return ({ HTMLAttributes }) => {
      const dom = document.createElement('div');
      applyAttributes(dom, this.options.HTMLAttributes, HTMLAttributes, { 'data-type': this.name });
      return { dom, contentDOM: dom };
    };
  },
  addStorage() {
    return {
      markdown: {
        serialize(state, node) {
          state.write('\n');
          state.renderContent(node);
        },
        parse: {},
      } satisfies MarkdownNodeSpec,
    };
  },
});

export const DetailsBlock = Details.extend({
  addInputRules() {
    return [
      new InputRule({
        find: /^\s*>\s$/,
        handler: ({ range, chain }) => {
          chain().deleteRange(range).setDetails().run();
        },
      }),
    ];
  },
  addKeyboardShortcuts() {
    const parentShortcuts = this.parent?.();
    return {
      ...parentShortcuts,
      Enter: (args) => {
        const { state, view } = args.editor;
        const { $head } = state.selection;

        // Only intercept: cursor in summary + content visible
        if (
          $head.parent.type === state.schema.nodes.detailsSummary
          && (view.domAtPos($head.after() + 1).node as HTMLElement).offsetParent !== null
        ) {
          // Move cursor into existing content instead of inserting new paragraph at index 0
          const sel = Selection.near(state.doc.resolve($head.after() + 1), 1);
          view.dispatch(state.tr.setSelection(sel).scrollIntoView());
          return true;
        }

        return parentShortcuts?.Enter?.(args) ?? false;
      },
    };
  },
  addAttributes() {
    return {
      open: {
        default: true,
        parseHTML: (element) => element.hasAttribute('open'),
        renderHTML: ({ open }) => (open ? { open: '' } : {}),
      },
    };
  },
  addStorage() {
    return {
      markdown: {
        serialize(state, node) {
          state.write(node.attrs.open ? '<details open>\n' : '<details>\n');
          state.renderContent(node);
          state.ensureNewLine();
          state.write('</details>');
          state.closeBlock(node);
        },
        parse: {},
      } satisfies MarkdownNodeSpec,
    };
  },
  addNodeView() {
    const { name, options, type } = this;
    return ({ editor, getPos, node, HTMLAttributes }) => {
      const dom = document.createElement('div');
      applyAttributes(dom, options.HTMLAttributes, HTMLAttributes, { 'data-type': name });

      const toggle = dom.appendChild(document.createElement('span'));
      toggle.contentEditable = 'false';
      // The text keeps the focus, and what is selected in it
      toggle.addEventListener('mousedown', (event) => event.preventDefault());

      const content = dom.appendChild(document.createElement('div'));
      // Where the text is only read, its summary opens it too
      content.addEventListener('click', ({ target }) => {
        if (editor.isEditable || !window.getSelection()?.isCollapsed) return;
        if ((target as Element).closest('a, summary')?.parentElement === content) press();
      });

      let open: boolean;
      show(node.attrs.open);

      function show(isOpen: boolean) {
        open = isOpen;
        dom.classList.toggle(options.openClassName, open);
        const button = h(IconButton, {
          'icon': open ? ChevronDown : ChevronRight,
          'label': open ? 'Collapse' : 'Expand',
          'size': 'sm',
          'aria-expanded': open,
          // An arrow in a text, and no opener of a menu, which stays marked while that is open
          'class': '[&:not(:hover)]:!bg-transparent',
          'onClick': press,
        });
        render(button, toggle);
      }

      function press() {
        // Seen first: the extension moves a cursor out of what it finds hidden while it takes the change in
        show(!open);
        if (!editor.isEditable) return;
        const { from, to } = editor.state.selection;
        editor
          .chain()
          .command(({ tr }) => {
            const pos = getPos();
            if (pos === undefined || tr.doc.nodeAt(pos)?.type !== type) return false;
            tr.setNodeMarkup(pos, undefined, { open });
            return true;
          })
          .setTextSelection({ from, to })
          .run();
      }

      return {
        dom,
        contentDOM: content,
        update: (updated) => {
          if (updated.type !== type) return false;
          show(updated.attrs.open);
          return true;
        },
        // The button is no part of the text: what is pressed in it writes nothing there, and what it draws is nothing typed
        stopEvent: ({ target }) => toggle.contains(target as Node),
        ignoreMutation: (mutation) => mutation.type !== 'selection' && !content.contains(mutation.target),
        destroy: () => render(null, toggle),
      };
    };
  },
}).configure({
  persist: true,
  HTMLAttributes: { class: 'details-block' },
});
