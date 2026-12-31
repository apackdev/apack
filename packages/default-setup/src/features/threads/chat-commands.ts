import type { AgentMode } from '#features/agents/be/provider.ts';

/** A slash command that the chat does itself: no agent is told of it, and no thread keeps it */
interface ChatCommand {
  readonly description: string;
  /** What may follow its name, where that is the same for every agent */
  readonly usage?: string;
}

const startAnew: ChatCommand = { description: 'Start another chat in the same folder' };

/**
 * By the names that they have in the agents' terminals. All but the first two choose what the pickers under the message choose, and
 * one that has to be told what opens its picker where nothing follows its name
 */
export const CHAT_COMMANDS = {
  new: startAnew,
  clear: startAnew,
  model: { description: 'Choose the model that answers', usage: '[model]' },
  effort: { description: 'Choose how much the model thinks' },
  fast: { description: 'Turn fast mode on or off', usage: '[on | off]' },
  plan: { description: 'Have the agent make a plan first', usage: '[what to plan]' },
  permissions: { description: 'Choose what the agent does without asking' },
} as const satisfies Readonly<Record<string, ChatCommand>>;

export type ChatCommandName = keyof typeof CHAT_COMMANDS;

/** Those there are with an agent that has these modes: not every one has any, or plans */
export const chatCommandsWith = (modes: ReadonlyArray<Pick<AgentMode, 'plans'>>): ChatCommandName[] =>
  (Object.keys(CHAT_COMMANDS) as ChatCommandName[]).filter((name) => {
    if (name === 'permissions') return modes.length > 0;
    return name !== 'plan' || modes.some(({ plans }) => plans);
  });
