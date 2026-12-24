import type { AnyExtension } from '@tiptap/vue-3';
import { markInputRule } from '@tiptap/core';
import type { Node as DocumentNode } from '@tiptap/pm/model';
import Code from '@tiptap/extension-code';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import { Table } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Placeholder from '@tiptap/extension-placeholder';
import { Markdown, type MarkdownStorage } from 'tiptap-markdown';
import { CodeBlockCopy } from './extensions/internal/code-block-copy.ts';
import Highlight from '@tiptap/extension-highlight';
import { ResizableImage } from './extensions/internal/resizable-image.ts';
import { getEditorConfig } from './internal/editor-config.ts';
import { ListShiftEnter } from './extensions/internal/list-shift-enter.ts';
import { MarkdownParseFixes } from './extensions/internal/markdown-parse-fixes.ts';
import { EmptyLinePreserver } from './extensions/internal/empty-line-preserver.ts';
import { BlockquotePipe } from './extensions/internal/blockquote-pipe.ts';
import { DetailsBlock, DetailsBlockSummary, DetailsBlockContent } from './extensions/internal/details-block.ts';
import { ImageUploadPlaceholder } from './extensions/internal/image-upload-placeholder.ts';
import { ImageSelectionDecoration } from './extensions/internal/image-selection-decoration.ts';
import { CustomHorizontalRule } from './extensions/internal/custom-horizontal-rule.ts';
import { SearchAndFind } from './extensions/internal/search.ts';
import { CommandSuggestion, type SlashCommand } from './extensions/command-suggestion.ts';
import { TextColor } from './internal/text-color.ts';

declare module '@tiptap/core' {
  // `Markdown` keeps this on every editor made here. Its package doesn't declare it, nor the two that do its work
  interface Storage {
    markdown: MarkdownStorage & { parser: { parse(markdown: string): string }; serializer: { serialize(document: DocumentNode): string } };
  }
}

// Custom Code extension: don't trigger inline code when backtick is followed by a space.
// Default regex: /(^|[^`])`([^`]+)`(?!`)$/
// Modified:      /(^|[^`])`([^\s`][^`]*)`(?!`)$/  — first char inside backticks must be non-whitespace
const codeInputRegex = /(^|[^`])`([^\s`][^`]*)`(?!`)$/;
const CustomCode = Code.extend({
  addInputRules() {
    return [
      markInputRule({
        find: codeInputRegex,
        type: this.type,
      }),
    ];
  },
});

/** Code in a message has no key: ⌘E is left to the window there, whose chat shows and hides the list of threads by it */
const CodeInMessage = CustomCode.extend({ addKeyboardShortcuts: () => ({}) });

/**
 * The starter kit, with its underline on ⌘U alone. It has it on the capital letter as well, for Caps Lock, and so takes ⇧⌘U
 * too, by which the window goes to what needs the person. With Caps Lock on, ⌘U is still found by the key it is on.
 */
const Starter = StarterKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map((extension) => {
      if (extension.name !== 'underline') return extension;
      return extension.extend({
        addKeyboardShortcuts() {
          return { 'Mod-u': () => this.editor.commands.toggleUnderline() };
        },
      });
    });
  },
});

export type TiptapMode = 'editor' | 'input' | 'viewer';
export type TiptapVariant = 'full' | 'chat';

/** The block boundary used by ConversationViewer for each independently authored message. */
export const conversationMessageNodeName = 'conversationMessage';

interface CreateExtensionsOptions {
  mode: TiptapMode;
  variant?: TiptapVariant;
  placeholder?: string;
  /** What a message can begin with after a `/`, for a kind of editor that messages are written in */
  commands?: () => readonly SlashCommand[];
  injectedExtensions?: AnyExtension[];
}

function createFullExtensions(mode: TiptapMode): AnyExtension[] {
  // Note: BlockquotePipe is NOT in this list anymore — it's pushed
  // unconditionally in createExtensions below so the chat viewer can render
  // `> …` blockquotes (which agents write, and notes on what a tool did).
  return [
    Table.configure({ resizable: mode !== 'viewer' }),
    TableRow,
    TableCell,
    TableHeader,
    TaskList,
    TaskItem.configure({ nested: true }),
    ResizableImage.configure({ inline: false, allowBase64: false }),
    ImageSelectionDecoration,
    DetailsBlockSummary,
    DetailsBlockContent,
    DetailsBlock,
  ];
}

export function createExtensions({ mode, variant = 'full', placeholder, commands, injectedExtensions = [] }: CreateExtensionsOptions) {
  const cfg = getEditorConfig(mode, variant);

  const extensions: AnyExtension[] = [
    Starter.configure({
      paragraph: false,
      trailingNode: cfg.editable && cfg.richFormatting ? {} : false,
      codeBlock: false,
      link: false,
      blockquote: false,
      gapcursor: false,
      horizontalRule: false,
      dropcursor: { color: 'rgb(var(--accent-text) / 0.5)', width: 4 },
      code: false,
      listKeymap: {
        listTypes: [
          { itemName: 'listItem', wrapperNames: ['bulletList', 'orderedList'] },
          { itemName: 'taskItem', wrapperNames: ['taskList'] },
        ],
      },
      ...(!cfg.richFormatting && { heading: false, strike: false }),
    }),
    // Blockquote is loaded unconditionally (custom input rule is `|<space>`,
    // not `>`, so it doesn't collide with `>`-typed chat input). This ensures
    // the chat viewer has a `blockquote` schema node to parse markdown like
    // `> text` into — without it, tiptap-markdown falls back to inserting the
    // raw `<blockquote><p>…</p></blockquote>` HTML as literal text.
    BlockquotePipe,
    Markdown.configure({
      html: cfg.markdownHtml,
      breaks: cfg.markdownBreaks,
      transformCopiedText: true,
      transformPastedText: true,
    }),
    MarkdownParseFixes,
    CodeBlockCopy,
    Link.configure({
      openOnClick: false,
      autolink: true,
    }),
    (mode === 'input' ? CodeInMessage : CustomCode).configure({ HTMLAttributes: { spellcheck: 'false' } }),
    EmptyLinePreserver,
    ...injectedExtensions,
  ];

  if (cfg.richFormatting) extensions.push(TextColor, Highlight.configure({ multicolor: true }), CustomHorizontalRule);
  if (cfg.fullExtensions) extensions.push(...createFullExtensions(mode));
  if (!cfg.fullExtensions && mode === 'viewer') {
    extensions.push(Table.configure({ resizable: false }), TableRow, TableCell, TableHeader);
  }
  if (cfg.listShiftEnter) extensions.push(ListShiftEnter);
  if (cfg.editorInteractions) extensions.push(ImageUploadPlaceholder);
  if (cfg.searchBar) extensions.push(SearchAndFind);
  if (cfg.commandSuggestion) extensions.push(CommandSuggestion.configure({ ...(commands && { commands }) }));
  if (placeholder)
    extensions.push(
      Placeholder.configure({
        placeholder: ({ node, pos }) => {
          if (node.type.name === 'heading') return `Heading ${node.attrs.level}`;
          if (node.type.name === 'codeBlock') return '';
          if (node.type.name === 'detailsSummary') return 'Toggle summary';
          // Whether it is the only line is left to the style sheet: while this is asked, the editor still has the text as it was
          return pos === 0 ? placeholder : '';
        },
        includeChildren: true,
      }),
    );

  return extensions;
}
