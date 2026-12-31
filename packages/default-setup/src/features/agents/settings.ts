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
      mode: optional(
        text({
          label: 'Mode for new threads',
          help: "What the agent may do without asking, and whether it plans first. When it isn't set, it edits files in its folder and asks about the rest.",
        }),
      ),
    }),
    {
      label: 'Agents',
      help: 'Claude Code and Codex: whether each is turned off, its name, where its program is, and what new threads with it start with.',
      default: {},
    },
  ),
  defaultAgent: optional(
    text({
      label: 'Agent for new threads',
      help: "The agent that new threads start with. When it isn't set, the one you used last.",
    }),
  ),
  oneOffAgent: optional(
    text({
      label: 'Agent for short answers',
      help: "The agent that writes commit messages, database queries and recaps. When it isn't set, the agent for new threads.",
    }),
  ),
};
