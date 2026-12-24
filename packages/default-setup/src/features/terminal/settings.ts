import { bool, choice, list, number, object, text } from '@apackdev/sdk/define';

export const settings = {
  restore: bool({
    label: 'Restore terminals on startup',
    help: 'Reopens your terminals with what was on their screens. Until you close a terminal, its output is kept in a file that only you can read.',
    default: true,
  }),
  confirmClose: bool({ label: 'Confirm before closing terminals', default: true }),
  closeOnTabClose: bool({
    label: 'Close terminals with their tabs',
    help: 'When off, the terminal stays in the terminal panel and keeps running.',
    default: true,
  }),
  max: number({
    label: 'Maximum number of terminals',
    help: 'How many terminals can be open at once. 0 means no limit.',
    default: 25,
    min: 0,
    step: 1,
  }),
  shellIntegration: bool({
    label: 'Enable shell integration',
    help: 'Lets apack follow the folder a terminal is in and the commands it runs. To do this, your shell loads a small script when it starts.',
    default: true,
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
  copyOnSelect: bool({
    label: 'Copy on select',
    help: 'Copies text as soon as you finish selecting it in a terminal.',
    default: false,
  }),
  clipboardWrite: bool({
    label: 'Let programs copy to the clipboard',
    help: 'Needed to copy from tmux or from an editor over SSH. When off, programs that try to copy are ignored.',
    default: true,
  }),
  bell: choice({
    options: { mark: 'Only mark it', flash: 'Flash it', notify: 'Notify me', both: 'Flash it and notify me' },
    label: 'When a terminal rings the bell',
    help: 'The terminal is marked in its tab and in the list until you look at it. It flashes at most twice a second, and you are notified only while apack is in the background.',
    default: 'flash',
  }),
  scripts: list(
    object({
      id: text({ readOnly: true }),
      label: text({ label: 'Name' }),
      command: text({ label: 'Command', placeholder: 'npm run dev' }),
    }),
    {
      label: 'Scripts',
      help: 'Commands you can run with the ▶ button above the terminals.',
      default: [
        { id: 'ts_default_1', label: 'Dev', command: 'npm run dev' },
        { id: 'ts_default_2', label: 'Build', command: 'npm run build' },
        { id: 'ts_default_3', label: 'Test', command: 'npm test' },
      ],
    },
  ),
  targets: list(
    object({
      id: text({ readOnly: true }),
      label: text({ label: 'Name' }),
      command: text({ label: 'Command', placeholder: 'ssh devbox apack-terminal proxy' }),
    }),
    {
      label: 'Targets',
      help: "Other places where terminals can run, such as another computer or a container. Each command starts apack-terminal's proxy there, so apack-terminal must be installed in that place. To open one, choose “New terminal on …” in the menu above the terminals.",
      default: [],
    },
  ),
};
