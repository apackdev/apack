import { bool, object, optional, record, text } from '@apackdev/sdk/define';

export const settings = {
  agents: record(
    object({
      name: optional(text({ label: 'Name', help: 'The name shown in apack.' })),
      off: optional(bool({ label: 'Turned off', help: "You can't choose this agent for new messages." })),
      program: optional(
        text({
          label: 'Program',
          help: "The path of the agent's program. When it isn't set, apack looks in the usual places.",
        }),
      ),
    }),
    {
      label: 'Agents',
      help: 'Claude Code and Codex: whether each is turned off, its name, and where its program is.',
      default: {},
    },
  ),
  defaultAgent: optional(
    text({
      label: 'Agent for new threads',
      help: "The agent that new threads start with. When it isn't set, the one you used last.",
    }),
  ),
  plansFirst: bool({
    label: 'Start in plan mode',
    help: 'In a new thread, the agent changes nothing until you approve its plan.',
    default: true,
  }),
  oneOffAgent: optional(
    text({
      label: 'Agent for short answers',
      help: "The agent that writes commit messages, database queries and recaps. When it isn't set, the agent for new threads.",
    }),
  ),
  phases: object(
    {
      plan: object(
        {
          label: text({ label: 'Name', default: 'Plan' }),
          color: text({ label: 'Color', default: '#3B82F6', control: 'color' }),
        },
        { label: 'Plan mode' },
      ),
      edit: object(
        {
          label: text({ label: 'Name', default: 'Edit' }),
          color: text({ label: 'Color', default: '#6B7280', control: 'color' }),
        },
        { label: 'Edit mode' },
      ),
    },
    { label: 'Mode names and colors' },
  ),
};
