import { bool, choice, list, nullable, number, object, text } from '@apackdev/sdk/define';

export const settings = {
  restoreTerminals: bool({
    label: 'Restore terminals on startup',
    help: 'Reopens your terminals with what was on their screens. Until you close a terminal, its output is kept in a file that only you can read.',
    default: true,
  }),
  terminalClipboardWrite: bool({
    label: 'Let programs copy to the clipboard',
    help: 'Needed to copy from tmux or from an editor over SSH. When off, programs that try to copy are ignored.',
    default: true,
  }),
  copyOnSelect: bool({
    label: 'Copy on select',
    help: 'Copies text as soon as you finish selecting it in a terminal.',
    default: false,
  }),
  cursorStyle: choice({
    options: { block: 'Block', bar: 'Bar', underline: 'Underline' },
    label: 'Cursor shape',
    help: 'For the focused terminal. Programs can change it temporarily.',
    default: 'bar',
  }),
  cursorInactiveStyle: choice({
    options: { hollow: 'Hollow block', block: 'Block', bar: 'Bar', underline: 'Underline' },
    label: 'Cursor shape when not focused',
    help: 'For terminals that are visible but not focused.',
    default: 'hollow',
  }),
  cursorBlink: choice({
    options: { program: 'Set by programs', on: 'Blinking', off: 'Steady' },
    label: 'Cursor blinking',
    help: '“Set by programs” blinks unless a program turns it off. A program that sets its own cursor overrides the other options too.',
    default: 'program',
  }),
  linkPreview: choice({
    options: { osc8: 'Links set by programs', all: 'All links', off: 'Off' },
    label: 'Show link addresses',
    help: 'Shows the address when you point at a link. The text of a link set by a program can differ from its address.',
    default: 'osc8',
  }),
  bellFlash: bool({
    label: 'Flash the terminal when it rings the bell',
    help: 'At most twice a second.',
    default: true,
  }),
  bellNotification: bool({
    label: 'Notify me when a terminal rings the bell',
    help: 'Only while apack is in the background.',
    default: false,
  }),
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
  enableShellIntegration: bool({
    label: 'Enable shell integration',
    help: 'Lets apack follow the folder a terminal is in and the commands it runs. To do this, your shell loads a small script when it starts.',
    default: true,
  }),
  confirmTerminalClose: bool({ label: 'Confirm before closing terminals', default: true }),
  closeTerminalOnTabClose: bool({
    label: 'Close terminals with their tabs',
    help: 'When off, the terminal stays in the terminal panel and keeps running.',
    default: true,
  }),
  maxTerminals: number({
    label: 'Maximum number of terminals',
    help: 'How many terminals can be open at once. 0 means no limit.',
    default: 25,
    min: 0,
    step: 1,
  }),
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
  terminalScripts: list(
    object({
      id: text({ readOnly: true }),
      label: text({ label: 'Name' }),
      command: text({ label: 'Command', placeholder: 'npm run dev' }),
    }),
    {
      label: 'Terminal scripts',
      help: 'Commands you can run with the ▶ button above the terminals.',
      default: [
        { id: 'ts_default_1', label: 'Dev', command: 'npm run dev' },
        { id: 'ts_default_2', label: 'Build', command: 'npm run build' },
        { id: 'ts_default_3', label: 'Test', command: 'npm test' },
      ],
    },
  ),
  terminalTargets: list(
    object({
      id: text({ readOnly: true }),
      label: text({ label: 'Name' }),
      command: text({ label: 'Command', placeholder: 'ssh devbox apack-terminal proxy' }),
    }),
    {
      label: 'Terminal targets',
      help: "Other places where terminals can run, such as another computer or a container. Each command starts apack-terminal's proxy there, so apack-terminal must be installed in that place. To open one, choose “New Terminal on …” in the menu above the terminals.",
      default: [],
    },
  ),
};
