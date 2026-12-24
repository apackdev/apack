import { bool, nullable, text } from '@apackdev/sdk/define';

export const settings = {
  defaultBaseDirectory: nullable(
    text({
      label: 'Default folder',
      help: 'Code opens this folder on startup instead of the last one you used, and new threads work there until you open another.',
      placeholder: 'Last opened folder',
      control: 'directory',
    }),
    { default: null },
  ),
  baseDirectory: nullable(text({ readOnly: true }), { default: null }),
  mdEditorDefault: bool({
    label: 'Use the rich text editor for Markdown files',
    help: 'Opens .md files as formatted text instead of code.',
    default: true,
  }),
  enablePreview: bool({
    label: 'Enable preview tabs',
    help: 'Clicking a file opens it in a preview tab, which the next file you click replaces. Double-click or edit the file to keep its tab.',
    default: true,
  }),
};
