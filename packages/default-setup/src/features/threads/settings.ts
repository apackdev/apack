import { bool, choice, list, number, object, optional, text } from '@apackdev/sdk/define';

export const settings = {
  chat: object(
    {
      skipRevertConfirm: optional(
        bool({
          label: 'Revert without asking',
          help: 'Skip the confirmation when you revert a thread to an earlier message.',
        }),
      ),
      quickPrompts: list(object({ id: text({ readOnly: true }), text: text({ label: 'Prompt' }) }), {
        label: 'Quick prompts',
        help: 'Short prompts you can insert into a message.',
        default: [
          { id: 'qp_1', text: 'Write a commit message' },
          { id: 'qp_2', text: 'Plan thoroughly before implementing' },
          { id: 'qp_3', text: 'Please investigate thoroughly and report back.' },
          {
            id: 'qp_4',
            text: 'Conduct a thorough review of these changes for bugs and completeness, then report back with findings',
          },
          {
            id: 'qp_5',
            text: 'Clean up the changes, making the code more succinct, simple, and maintainable.',
          },
          { id: 'qp_6', text: 'Summarize the conversation to a md file' },
        ],
      }),
      quickPromptNumberKeyInserts: bool({
        label: 'Insert with number keys',
        help: 'With the quick prompts open, press a number to insert that prompt. When off, the prompt is copied instead.',
        default: true,
      }),
    },
    { label: 'Chat' },
  ),
  statuses: list(object({ color: text({ label: 'Color', control: 'color' }), label: text({ label: 'Status' }) }), {
    label: 'Statuses',
    help: 'The statuses a thread can have, in the order they appear.',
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
    help: 'Tags to choose from, with their colors. You can also type a new tag on a thread.',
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
      label: text({ label: 'Name' }),
      busy: bool({ label: 'Animated' }),
    }),
    {
      label: 'Activity',
      help: 'The dot beside a thread. From top to bottom: idle, working, waiting for you, failed, and finished since you last looked.',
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
    label: 'Open threads in the chat',
    help: "Clicking a thread opens its chat. When off, it opens the thread's details.",
    default: true,
  }),
  showOnlyRootThreads: bool({
    label: 'Hide child threads',
    help: 'Leave child threads out of the list. You can still open them from their parent thread.',
    default: true,
  }),
  skipArchiveConfirm: bool({
    label: 'Archive without asking',
    help: 'Skip the confirmation when you archive a thread.',
    default: false,
  }),
  recentThreadsLimit: number({
    label: 'Number of recent threads',
    help: 'How many threads the “Recent threads” list below the chat shows.',
    default: 7,
    min: 0,
    max: 50,
    step: 1,
  }),
  recentThreadsSortOrder: choice({
    options: { created: 'Date created', visited: 'Last opened', message: 'Last message' },
    label: 'Sort recent threads by',
    default: 'visited',
  }),
  recordingLimitMinutes: number({
    label: 'Voice input limit',
    help: 'Voice input stops automatically after this long.',
    default: 3,
    min: 1,
    max: 60,
    unit: 'minutes',
  }),
};
