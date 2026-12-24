import { bool, choice, list, nullable, number, object, optional, text } from '@apackdev/sdk/define';

export const settings = {
  chat: object(
    {
      skipRevertConfirm: optional(
        bool({
          label: 'Revert without asking',
          help: 'Take a thread back to a message at once, with no question first.',
        }),
      ),
      quickPrompts: list(object({ id: text({ readOnly: true }), text: text({ label: 'Prompt' }) }), {
        label: 'Quick prompts',
        help: 'Short prompts to put into what you write.',
        default: [
          { id: 'qp_1', text: 'Write a commit message' },
          { id: 'qp_2', text: 'Plan thoroughly before implementing' },
          { id: 'qp_3', text: 'Please investigate thoroughly and report back.' },
          {
            id: 'qp_4',
            text: 'Conduct a thorough review of these changes for bugs and completeness, than report back with findings',
          },
          {
            id: 'qp_5',
            text: 'Cleanup the changes making making the code more succinct, simple, and maintainable.',
          },
          { id: 'qp_6', text: 'Summarize the conversation to a md file' },
        ],
      }),
      quickPromptNumberKeyInserts: bool({
        label: 'Insert by number',
        help: 'A number key puts the prompt into the chat. While this is off, it copies the prompt.',
        default: true,
      }),
      hotkeys: object(
        {
          textToSpeech: nullable(
            object(
              { key: text(), modifiers: list(text()), global: optional(bool()) },
              { label: 'Speak', help: 'Held down while you say what is to be written.', control: 'shortcut' },
            ),
            { default: { key: 'r', modifiers: ['cmd'], global: true } },
          ),
          quickPrompts: nullable(
            object(
              { key: text(), modifiers: list(text()), global: optional(bool()) },
              { label: 'Quick prompts', help: 'Open the quick prompts, or close them.', control: 'shortcut' },
            ),
            { default: { key: 'd', modifiers: ['cmd'], global: true } },
          ),
          closeTab: nullable(
            object(
              { key: text(), modifiers: list(text()), global: optional(bool()) },
              { label: 'Close the tab', help: "Close the thread's tab that is open.", control: 'shortcut' },
            ),
            { default: { key: 'w', modifiers: ['cmd'] } },
          ),
        },
        { label: 'Shortcuts' },
      ),
    },
    { label: 'Chat' },
  ),
  statuses: list(object({ color: text({ label: 'Color', control: 'color' }), label: text({ label: 'Status' }) }), {
    label: 'Statuses',
    help: 'What a thread can be marked as, in this order.',
    default: [
      { label: 'Backlog', color: '#6B7280' },
      { label: 'Open', color: '#3B82F6' },
      { label: 'In Progress', color: '#F59E0B' },
      { label: 'In Review', color: '#A855F7' },
      { label: 'Done', color: '#10B981' },
    ],
    min: 1,
  }),
  tags: list(object({ color: optional(text({ label: 'Color', control: 'color' })), name: text({ label: 'Tag' }) }), {
    label: 'Tags',
    help: 'What threads can be sorted by. One that is typed on a thread needs no line here.',
    default: [
      { name: 'High Priority', color: '#F59E0B' },
      { name: 'Low Priority', color: '#6B7280' },
      { name: 'Bug', color: '#EF4444' },
      { name: 'Feature', color: '#10B981' },
      { name: 'Enhancement', color: '#3B82F6' },
      { name: 'Documentation', color: '#6366F1' },
      { name: 'claude-code', color: '#7C3AED' },
    ],
  }),
  chatStates: list(
    object({
      id: text({ readOnly: true }),
      color: text({ label: 'Color', control: 'color' }),
      label: text({ label: 'State' }),
      busy: bool({ label: 'Moves' }),
    }),
    {
      label: 'Chat states',
      help: 'The dot of a thread, from top to bottom: nothing under way, its agent at work, waiting for you, failed, and done since you looked. One that moves draws the eye.',
      default: [
        { id: 'idle', label: 'Idle', color: '#6B7280', busy: false },
        { id: 'working', label: 'Working', color: '#FACC15', busy: true },
        { id: 'paused', label: 'Paused', color: '#F59E0B', busy: false },
        { id: 'error', label: 'Error', color: '#EF4444', busy: false },
        { id: 'success', label: 'Success', color: '#10B981', busy: false },
      ],
      min: 5,
      max: 5,
    },
  ),
  clickToChat: bool({
    label: 'Open the chat',
    help: 'A click on a thread opens its chat. While this is off, it opens its details.',
    default: true,
  }),
  showOnlyRootThreads: bool({
    label: 'Only root threads',
    help: 'Leave out the threads that are under another. They are still found from that one.',
    default: true,
  }),
  skipArchiveConfirm: bool({
    label: 'Archive without asking',
    help: 'Archive a thread at once, with no question first.',
    default: false,
  }),
  recentThreadsLimit: number({
    label: 'Recent threads',
    help: 'How many are listed above what you write in an empty chat.',
    default: 7,
    min: 0,
    max: 50,
    step: 1,
  }),
  recentThreadsSortOrder: choice({
    options: { created: 'Last created', visited: 'Last visited', message: 'Last written in' },
    label: 'Order of recent threads',
    default: 'visited',
  }),
  recordingLimitMinutes: number({
    label: 'Longest recording',
    help: 'Recording what you say ends by itself after this long.',
    default: 3,
    min: 1,
    max: 60,
    unit: 'minutes',
  }),
};
