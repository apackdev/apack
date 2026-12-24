import type { Editor } from '@tiptap/vue-3';
import type { BlockItem } from '@apackdev/sdk/fe';
import { CodeSquare, Heading1, Heading2, Heading3, List, ListChecks, ListOrdered, Pilcrow, Quote } from 'lucide-vue-next';

/** What a line can be made. For all but text, the same command makes it text again */
export interface BlockKind extends BlockItem {
  isActive(editor: Editor): boolean;
}

const heading = (level: 1 | 2 | 3, icon: BlockKind['icon']): BlockKind => ({
  label: `Heading ${level}`,
  icon,
  isActive: (editor) => editor.isActive('heading', { level }),
  command: (editor) => editor.chain().focus().toggleHeading({ level }).run(),
});

const OTHERS: readonly BlockKind[] = [
  heading(1, Heading1),
  heading(2, Heading2),
  heading(3, Heading3),
  {
    label: 'Bulleted list',
    icon: List,
    isActive: (editor) => editor.isActive('bulletList'),
    command: (editor) => editor.chain().focus().toggleBulletList().run(),
  },
  {
    label: 'Numbered list',
    icon: ListOrdered,
    isActive: (editor) => editor.isActive('orderedList'),
    command: (editor) => editor.chain().focus().toggleOrderedList().run(),
  },
  {
    label: 'Checklist',
    icon: ListChecks,
    isActive: (editor) => editor.isActive('taskList'),
    command: (editor) => editor.chain().focus().toggleTaskList().run(),
  },
  {
    label: 'Quote',
    icon: Quote,
    isActive: (editor) => editor.isActive('blockquote'),
    command: (editor) => editor.chain().focus().toggleBlockquote().run(),
  },
  {
    label: 'Code block',
    icon: CodeSquare,
    isActive: (editor) => editor.isActive('codeBlock'),
    command: (editor) => editor.chain().focus().toggleCodeBlock().run(),
  },
];

export const BLOCK_KINDS: readonly BlockKind[] = [
  {
    label: 'Text',
    icon: Pilcrow,
    isActive: (editor) => editor.isActive('paragraph') && !OTHERS.some(({ isActive }) => isActive(editor)),
    command: (editor) => editor.chain().focus().setParagraph().run(),
  },
  ...OTHERS,
];
