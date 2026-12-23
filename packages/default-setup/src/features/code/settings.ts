import { bool, choice, list, nullable, number, object, optional, record, text } from '@apackdev/sdk/define';

const shortcut = (label: string, help?: string) =>
  object({ key: text(), modifiers: list(text()), global: optional(bool()) }, { label, help, control: 'shortcut' });

export const settings = {
  hotkeys: object(
    {
      openTerminal: nullable(shortcut('Open terminal', 'In the folder that is open.'), { default: { key: '`', modifiers: ['ctrl'] } }),
      openTerminalTab: nullable(shortcut('Open terminal tab', 'A terminal beside the files that are open.'), {
        default: { key: '`', modifiers: ['ctrl', 'shift'] },
      }),
      focusSearch: nullable(shortcut('Focus search', 'Open the search panel and type in it.'), {
        default: { key: 'f', modifiers: ['cmd', 'shift'] },
      }),
      quickOpen: nullable(shortcut('Quick open', 'Go to a file by its name.'), { default: { key: 'p', modifiers: ['cmd'] } }),
      navigatePrevPanel: nullable(shortcut('Previous panel'), { default: { key: '[', modifiers: ['cmd', 'shift'] } }),
      navigateNextPanel: nullable(shortcut('Next panel'), { default: { key: ']', modifiers: ['cmd', 'shift'] } }),
      saveFile: nullable(shortcut('Save file'), { default: { key: 's', modifiers: ['cmd'] } }),
      closeTab: nullable(shortcut('Close tab'), { default: { key: 'w', modifiers: ['cmd'] } }),
    },
    { label: 'Shortcuts', help: 'They work while Code is open.' },
  ),
  restoreTerminals: bool({
    label: 'Restore terminals on startup',
    help: 'Terminals that were open come back, each with the screen it had. What a terminal prints is kept in a file only you can read until it is closed.',
    default: true,
  }),
  terminalClipboardWrite: bool({
    label: 'Let programs copy to the clipboard',
    help: 'This is how copying works in an editor over SSH or in tmux. Off, a program that asks for it is ignored.',
    default: true,
  }),
  copyOnSelect: bool({
    label: 'Copy a selection when you let go',
    help: 'Text you select in a terminal is copied as soon as you finish selecting it.',
    default: false,
  }),
  cursorStyle: choice({
    options: { block: 'Block', bar: 'Bar', underline: 'Underline' },
    label: 'Cursor shape',
    help: 'In the terminal that has the keyboard. A program can change it until it resets it.',
    default: 'bar',
  }),
  cursorInactiveStyle: choice({
    options: { hollow: 'Hollow block', block: 'Block', bar: 'Bar', underline: 'Underline' },
    label: 'Cursor shape without the keyboard',
    help: 'In a terminal that is showing but not focused.',
    default: 'hollow',
  }),
  cursorBlink: choice({
    options: { program: 'Left to programs', on: 'Blinking', off: 'Steady' },
    label: 'Blink the cursor',
    help: 'Left to programs, it blinks until one says otherwise. Your own choice holds until a program asks for a cursor of its own.',
    default: 'program',
  }),
  linkPreview: choice({
    options: { osc8: 'Declared links only', all: 'All links', off: 'Off' },
    label: 'Show where a link goes',
    help: 'While the pointer is over it. Declared links are those a program marked as links.',
    default: 'osc8',
  }),
  bellFlash: bool({
    label: 'Flash the terminal when it rings the bell',
    help: 'At most once in half a second.',
    default: true,
  }),
  bellNotification: bool({
    label: 'Notify me when a terminal rings the bell',
    help: 'While the app is in the background.',
    default: false,
  }),
  terminalStatusNotification: bool({
    label: 'Notify me when a program needs me',
    help: 'While the app is in the background, when a program such as Codex or Claude Code is waiting for you, has finished or has failed. Once for a terminal until you look at it.',
    default: true,
  }),
  defaultBaseDirectory: nullable(
    text({
      label: 'Default base directory',
      help: 'Code opens to it on startup, whichever folder was opened last.',
      placeholder: 'The one opened last',
      control: 'directory',
    }),
    { default: null },
  ),
  baseDirectory: nullable(text({ readOnly: true }), { default: null }),
  enableShellIntegration: bool({
    label: 'Enable shell integration',
    help: 'Follow which folder a terminal is in. It shows a short setup command as it starts.',
    default: true,
  }),
  confirmTerminalClose: bool({ label: 'Confirm before closing terminals', default: true }),
  closeTerminalOnTabClose: bool({
    label: 'Close a terminal with its tab',
    help: 'Otherwise it stays in the terminal panel and its program goes on.',
    default: true,
  }),
  maxTerminals: number({
    label: 'Maximum terminals',
    help: 'How many can be open at once. 0 is no limit.',
    default: 25,
    min: 0,
    step: 1,
  }),
  mdEditorDefault: bool({
    label: 'Use the rich text editor for Markdown files',
    help: 'Open .md files formatted, instead of as code.',
    default: true,
  }),
  enablePreview: bool({
    label: 'Enable preview tabs',
    help: 'A file you click once opens as a preview, whose tab the next one takes. Double-click it or edit it to keep the tab.',
    default: true,
  }),
  autoFetchRemote: bool({
    label: 'Auto-fetch remote',
    help: 'Look for new commits to pull from time to time.',
    default: false,
  }),
  autoFetchIntervalSeconds: number({
    label: 'Fetch interval',
    help: 'How often to look, while auto-fetch is on.',
    default: 180,
    min: 60,
    step: 1,
    unit: 'seconds',
  }),
  logGitCommands: bool({
    label: 'Log git commands',
    help: 'Write every git command the panel runs to the app’s log, with how long it took and whether it worked.',
    default: false,
  }),
  trustedRepositories: list(text({ readOnly: true }), {
    label: 'Trusted repositories',
    help: 'Git runs the programs that the configuration and hooks of these name. In one you remove, it asks again before it runs any.',
    default: [],
  }),
  terminalScripts: list(
    object({
      id: text({ readOnly: true }),
      label: text({ label: 'Name' }),
      command: text({ label: 'Command', placeholder: 'npm run dev' }),
    }),
    {
      label: 'Terminal scripts',
      help: 'Saved commands to run in new terminals, from the ▶ button in the terminal header.',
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
      help: 'Other places a terminal can run, such as another machine or a container, each as the command that runs apack-terminal’s proxy there. apack-terminal has to be installed in it. The terminal panel’s menu then offers “New Terminal on …”.',
      default: [],
    },
  ),
  showStashes: bool({ label: 'Show stashes', default: true }),
  showCommits: bool({ label: 'Show commits', default: true }),
  showWorktrees: bool({ label: 'Show worktrees', default: false }),
  trailersRemovedOnCommit: list(text({ placeholder: 'Signed-off-by', pattern: '^[A-Za-z0-9-]+$' }), {
    label: 'Trailers removed on commit',
    help: 'Lines at the end of a commit message with one of these keys, such as Co-authored-by:, are left out of what the panel commits or amends. The panel lists them under the message.',
    default: ['Co-authored-by'],
  }),
  cliPaths: record(text(), { readOnly: true, default: {} }),
};
