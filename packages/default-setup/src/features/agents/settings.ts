import { bool, object, optional, record, text } from '@apackdev/sdk/define';

export const settings = {
  agents: record(
    object({
      name: optional(text({ label: 'Name', help: 'What it is called here.' })),
      off: optional(bool({ label: 'Turned off', help: 'It can not be chosen for what is said next.' })),
      program: optional(
        text({
          label: 'Program',
          help: 'Where its program is. One that is not set is looked for where its installers put it.',
        }),
      ),
    }),
    {
      label: 'Agents',
      help: 'Claude Code and Codex: which are used, what each is called, where its program is, and how it works in new threads.',
      default: {},
    },
  ),
  defaultAgent: optional(
    text({
      label: 'New threads',
      help: 'The agent a new thread talks to. While none is chosen, the one that was talked to last.',
    }),
  ),
  plansFirst: bool({
    label: 'Plan first',
    help: 'A new thread starts by planning: its agent changes nothing until its plan is approved.',
    default: true,
  }),
  oneOffAgent: optional(
    text({
      label: 'Short answers',
      help: 'The agent that writes commit messages, database queries and recaps. While none is chosen, the one of new threads.',
    }),
  ),
  phases: object(
    {
      plan: object(
        {
          label: text({ label: 'Name', default: 'Plan' }),
          color: text({ label: 'Color', default: '#3B82F6', control: 'color' }),
        },
        { label: 'While it plans' },
      ),
      edit: object(
        {
          label: text({ label: 'Name', default: 'Edit' }),
          color: text({ label: 'Color', default: '#6B7280', control: 'color' }),
        },
        { label: 'While it carries out what you say' },
      ),
    },
    { label: 'What the two ways of working are called' },
  ),
};
