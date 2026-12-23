import { bool, choice, list, nullable, number, object, optional, record, text } from '@apackdev/sdk/define';

export const settings = {
  chat: object({
    defaultMode: text({ default: 'Claude Code' }),
    defaultPhase: text({ default: 'plan' }),
    modes: list(
      object({
        id: text(),
        name: text(),
        description: text(),
        hidden: optional(bool()),
        phases: optional(list(object({ id: text(), name: text(), description: text(), color: optional(text()) }))),
        disabled: optional(bool()),
      }),
      {
        default: [
          {
            id: 'birth',
            name: 'Birth',
            description: 'Assistant onboarding and setup mode',
            hidden: true,
          },
          {
            id: 'claude-code',
            name: 'Claude Code',
            description: 'Claude Code agent mode',
            phases: [
              {
                id: 'plan',
                name: 'Plan',
                description: 'Strategic planning and task breakdown',
                color: '#3B82F6',
              },
              {
                id: 'edit',
                name: 'Edit',
                description: 'Implementation and development',
                color: '#6B7280',
              },
            ],
          },
          {
            id: 'codex',
            name: 'Codex',
            description: 'OpenAI Codex agent mode',
            phases: [
              {
                id: 'plan',
                name: 'Plan',
                description: 'Strategic planning and exploration',
                color: '#3B82F6',
              },
              {
                id: 'default',
                name: 'Default',
                description: 'Implementation and development',
                color: '#6B7280',
              },
            ],
          },
          {
            id: 'manager',
            name: 'Manager',
            description: 'Delegate tasks and coordinate agents',
            hidden: true,
          },
        ],
      },
    ),
    hotkeys: record(nullable(object({ key: text(), modifiers: list(text()), global: optional(bool()) })), {
      default: {
        textToSpeech: { key: 'r', modifiers: ['cmd'], global: true },
        quickPrompts: { key: 'd', modifiers: ['cmd'], global: true },
        closeTab: { key: 'w', modifiers: ['cmd'] },
      },
    }),
    quickPrompts: list(object({ id: text(), text: text() }), {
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
    quickPromptNumberKeyInserts: bool({ default: true }),
    skipRevertConfirm: optional(bool()),
  }),
  statuses: list(object({ label: text(), color: text() }), {
    default: [
      { label: 'Backlog', color: '#6B7280' },
      { label: 'Open', color: '#3B82F6' },
      { label: 'In Progress', color: '#F59E0B' },
      { label: 'In Review', color: '#A855F7' },
      { label: 'Done', color: '#10B981' },
    ],
  }),
  tags: list(object({ name: text(), color: optional(text()) }), {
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
  chatStates: list(object({ id: text(), label: text(), color: text(), busy: bool() }), {
    default: [
      { id: 'idle', label: 'Idle', color: '#6B7280', busy: false },
      { id: 'working', label: 'Working', color: '#FACC15', busy: true },
      { id: 'paused', label: 'Paused', color: '#F59E0B', busy: false },
      { id: 'error', label: 'Error', color: '#EF4444', busy: false },
      { id: 'success', label: 'Success', color: '#10B981', busy: false },
    ],
  }),
  showOnlyRootThreads: bool({ default: false }),
  clickToChat: bool({ default: true }),
  recentThreadsLimit: number({ default: 7, min: 0, step: 1 }),
  recentThreadsSortOrder: choice({ options: ['created', 'visited', 'message'], default: 'visited' }),
  recordingLimitMinutes: number({ default: 3, min: 1, max: 60 }),
  skipArchiveConfirm: bool({ default: false }),
};
